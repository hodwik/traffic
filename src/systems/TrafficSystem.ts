import Phaser from 'phaser';
import { Car } from '../entities/Car';
import { House } from '../entities/House';
import { Destination } from '../entities/Destination';
import { Trip } from '../entities/Trip';
import { BuildingSystem } from './BuildingSystem';
import { PathfindingSystem } from './PathfindingSystem';
import { GridSystem } from './GridSystem';
import { DestinationColor, GridCoord, Direction } from '../types';
import { CAR_SPEED, GRID_SIZE, COLORS, TRAFFIC_CONFIG } from '../config/Constants';
import { PathSmoother } from '../utils/PathSmoother';
import { darkenColor } from '../utils/ColorUtils';

export class TrafficSystem {
  private cars: Map<string, Car>;
  private scene: Phaser.Scene;
  private buildingSystem: BuildingSystem;
  private pathfindingSystem: PathfindingSystem;
  private gridSystem: GridSystem;
  private carIdCounter: number = 0;
  private deliveredCars: number = 0;
  private roadOccupancy: Map<string, Map<Direction, number>>;
  private intersectionQueue: Map<string, string[]>;
  private leftTurningCars: Map<string, string>;
  private carLeftTurnIntersection: Map<string, string>;  // Maps carId → intersection key where it's marked as left-turning

  constructor(
    scene: Phaser.Scene,
    buildingSystem: BuildingSystem,
    pathfindingSystem: PathfindingSystem,
    gridSystem: GridSystem
  ) {
    this.scene = scene;
    this.buildingSystem = buildingSystem;
    this.pathfindingSystem = pathfindingSystem;
    this.gridSystem = gridSystem;
    this.cars = new Map();
    this.roadOccupancy = new Map();
    this.intersectionQueue = new Map();
    this.leftTurningCars = new Map();
    this.carLeftTurnIntersection = new Map();
  }

  private directionToRotation(direction: Direction): number {
    // Convert direction to rotation angle (in radians)
    // Default orientation is EAST (right), so that's 0 degrees
    switch (direction) {
      case Direction.EAST: return 0;
      case Direction.SOUTH: return Math.PI / 2;
      case Direction.WEST: return Math.PI;
      case Direction.NORTH: return -Math.PI / 2;
      case Direction.NE: return -Math.PI / 4;
      case Direction.SE: return Math.PI / 4;
      case Direction.SW: return (3 * Math.PI) / 4;
      case Direction.NW: return -(3 * Math.PI) / 4;
      default: return 0;
    }
  }

  /**
   * Interpolate rotation using shortest angle path
   */
  private interpolateRotation(current: number, target: number, speed: number, delta: number): number {
    // Normalize angle difference to -π to π
    const normalizeDiff = (angle: number) => {
      while (angle > Math.PI) angle -= Math.PI * 2;
      while (angle < -Math.PI) angle += Math.PI * 2;
      return angle;
    };

    const diff = normalizeDiff(target - current);
    const step = speed * (delta / 1000);

    // Snap to target if close enough
    if (Math.abs(diff) < step) {
      return target;
    }

    return current + Math.sign(diff) * step;
  }

  /**
   * Calculate rotation speed based on turn angle (adaptive)
   */
  private calculateRotationSpeed(currentAngle: number, targetAngle: number): number {
    const diff = Math.abs(targetAngle - currentAngle);
    const normalizedDiff = Math.min(diff, Math.PI * 2 - diff);

    // Base speed: π rad/s (180°/sec)
    const BASE_ROTATION_SPEED = Math.PI;

    // Faster rotation for sharper turns (90° vs 45°)
    const multiplier = normalizedDiff / (Math.PI / 2); // 0.5 for 45°, 1.0 for 90°

    return BASE_ROTATION_SPEED * (0.5 + multiplier * 0.5);
  }

  /**
   * Anticipate upcoming turn and start rotating early
   */
  private anticipateTurn(car: Car): void {
    if (car.pathIndex + 1 >= car.path.length) return;

    const nextWaypoint = car.path[car.pathIndex];
    const futureWaypoint = car.path[car.pathIndex + 1];

    // Check if next waypoint is a turn
    const currentDir = car.direction;
    const nextDir = this.gridSystem.calculateDirection(nextWaypoint, futureWaypoint);

    // Don't treat opposite directions (U-turns) as turns requiring smooth rotation
    if (currentDir !== nextDir && !this.gridSystem.areOppositeDirections(currentDir, nextDir)) {
      // Calculate distance to turn point
      const turnPoint = this.gridSystem.gridToWorld(nextWaypoint);
      const turnCenter = {
        x: turnPoint.x + GRID_SIZE / 2,
        y: turnPoint.y + GRID_SIZE / 2
      };

      const dx = turnCenter.x - car.currentPosition.x;
      const dy = turnCenter.y - car.currentPosition.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Start rotating when within threshold (60% of cell size)
      const ROTATION_START_DISTANCE = GRID_SIZE * 0.6;

      if (distance < ROTATION_START_DISTANCE && !car.isRotating) {
        car.isRotating = true;
        car.targetRotation = this.directionToRotation(nextDir);
        car.rotationSpeed = this.calculateRotationSpeed(car.currentRotation, car.targetRotation);
      }
    }
  }

  /**
   * Update car rotation smoothly each frame
   */
  private updateCarRotation(car: Car, delta: number): void {
    if (!car.isRotating) return;

    car.currentRotation = this.interpolateRotation(
      car.currentRotation,
      car.targetRotation,
      car.rotationSpeed,
      delta
    );

    car.sprite.setRotation(car.currentRotation);

    // Stop rotating when reached target (within 0.01 radians)
    if (Math.abs(car.currentRotation - car.targetRotation) < 0.01) {
      car.isRotating = false;
      car.currentRotation = car.targetRotation;
    }
  }

  private isAdjacentTo(pos1: GridCoord, pos2: GridCoord): boolean {
    const dx = Math.abs(pos1.x - pos2.x);
    const dy = Math.abs(pos1.y - pos2.y);
    // Adjacent means 1 cell away in cardinal directions, OR at the same position
    return (dx === 0 && dy === 1) || (dx === 1 && dy === 0) || (dx === 0 && dy === 0);
  }

  private incrementOccupancy(coord: GridCoord, direction: Direction): void {
    const key = this.gridSystem.coordToString(coord);

    if (!this.roadOccupancy.has(key)) {
      this.roadOccupancy.set(key, new Map<Direction, number>());
    }

    const directionMap = this.roadOccupancy.get(key)!;
    const current = directionMap.get(direction) || 0;
    directionMap.set(direction, current + 1);
  }

  private decrementOccupancy(coord: GridCoord, direction: Direction): void {
    const key = this.gridSystem.coordToString(coord);
    const directionMap = this.roadOccupancy.get(key);

    if (!directionMap) return;

    const current = directionMap.get(direction) || 0;
    if (current > 0) {
      directionMap.set(direction, current - 1);
    }
  }

  getOccupancy(coord: GridCoord, direction?: Direction): number {
    const key = this.gridSystem.coordToString(coord);
    const directionMap = this.roadOccupancy.get(key);

    if (!directionMap) return 0;

    // If direction specified, return for that direction only
    if (direction !== undefined) {
      return directionMap.get(direction) || 0;
    }

    // Otherwise return total (for visuals)
    let total = 0;
    for (const count of directionMap.values()) {
      total += count;
    }
    return total;
  }

  isCongested(coord: GridCoord): boolean {
    return this.getOccupancy(coord) >= TRAFFIC_CONFIG.MAX_CARS_PER_CELL;
  }

  private canEnterCell(coord: GridCoord, direction: Direction): boolean {
    // Strict: max 1 car per direction
    const occupancy = this.getOccupancy(coord, direction);
    return occupancy < 1;
  }

  private getSpeedMultiplier(coord: GridCoord): number {
    const occupancy = this.getOccupancy(coord);

    if (occupancy === 0 || occupancy === 1) {
      return TRAFFIC_CONFIG.SPEED_MULTIPLIERS.LIGHT;
    } else if (occupancy === 2) {
      return TRAFFIC_CONFIG.SPEED_MULTIPLIERS.MEDIUM;
    } else {
      return TRAFFIC_CONFIG.SPEED_MULTIPLIERS.HEAVY;
    }
  }

  private getTurnSlowdownMultiplier(car: Car): number {
    return this.isAboutToTurn(car) ? TRAFFIC_CONFIG.TURN_SLOWDOWN : 1.0;
  }

  private getIntersectionSlowdownMultiplier(targetCell: GridCoord): number {
    const type = this.getIntersectionType(targetCell);

    switch (type) {
      case 't-junction':
        return TRAFFIC_CONFIG.T_JUNCTION_SLOWDOWN;
      case 'crossroad':
        return TRAFFIC_CONFIG.CROSSROAD_SLOWDOWN;
      default:
        return 1.0;
    }
  }

  private isIntersection(coord: GridCoord): boolean {
    const neighbors = (this.pathfindingSystem as any)['roadSystem'].getNeighbors(coord);
    return neighbors.length >= 3;
  }

  private areOppositeDirections(dir1: Direction, dir2: Direction): boolean {
    if (dir1 === Direction.NONE || dir2 === Direction.NONE) return false;

    return (
      (dir1 === Direction.NORTH && dir2 === Direction.SOUTH) ||
      (dir1 === Direction.SOUTH && dir2 === Direction.NORTH) ||
      (dir1 === Direction.EAST && dir2 === Direction.WEST) ||
      (dir1 === Direction.WEST && dir2 === Direction.EAST)
    );
  }

  private isLeftTurn(currentDirection: Direction, nextDirection: Direction): boolean {
    if (currentDirection === Direction.NONE || nextDirection === Direction.NONE) {
      return false;
    }

    // Left turns are counterclockwise rotations
    return (
      (currentDirection === Direction.NORTH && nextDirection === Direction.WEST) ||
      (currentDirection === Direction.WEST && nextDirection === Direction.SOUTH) ||
      (currentDirection === Direction.SOUTH && nextDirection === Direction.EAST) ||
      (currentDirection === Direction.EAST && nextDirection === Direction.NORTH)
    );
  }

  private isCarMakingLeftTurn(car: Car): boolean {
    if (car.pathIndex + 1 >= car.path.length) return false;

    const currentDirection = car.direction;
    const nextWaypoint = car.path[car.pathIndex];
    const futureWaypoint = car.path[car.pathIndex + 1];

    const futureDirection = this.gridSystem.calculateDirection(nextWaypoint, futureWaypoint);

    return this.isLeftTurn(currentDirection, futureDirection);
  }

  private isRightTurn(currentDirection: Direction, nextDirection: Direction): boolean {
    if (currentDirection === Direction.NONE || nextDirection === Direction.NONE) {
      return false;
    }

    // Right turns are clockwise rotations
    return (
      (currentDirection === Direction.NORTH && nextDirection === Direction.EAST) ||
      (currentDirection === Direction.EAST && nextDirection === Direction.SOUTH) ||
      (currentDirection === Direction.SOUTH && nextDirection === Direction.WEST) ||
      (currentDirection === Direction.WEST && nextDirection === Direction.NORTH)
    );
  }

  private isCarMakingRightTurn(car: Car): boolean {
    if (car.pathIndex + 1 >= car.path.length) return false;

    const currentDirection = car.direction;
    const nextWaypoint = car.path[car.pathIndex];
    const futureWaypoint = car.path[car.pathIndex + 1];

    const futureDirection = this.gridSystem.calculateDirection(nextWaypoint, futureWaypoint);

    return this.isRightTurn(currentDirection, futureDirection);
  }

  private isAboutToTurn(car: Car): boolean {
    // Need at least 2 waypoints ahead to detect a turn
    if (car.pathIndex + 1 >= car.path.length) return false;

    const currentDirection = car.direction;
    const nextWaypoint = car.path[car.pathIndex];
    const futureWaypoint = car.path[car.pathIndex + 1];

    // Calculate direction after reaching next waypoint
    const futureDirection = this.gridSystem.calculateDirection(nextWaypoint, futureWaypoint);

    // Turn if direction changes and not a U-turn (opposite direction)
    if (currentDirection === futureDirection) return false;

    // Check if directions are opposite (not a turn, more like a U-turn)
    return !this.areOppositeDirections(currentDirection, futureDirection);
  }

  private getIntersectionType(coord: GridCoord): 'none' | 't-junction' | 'crossroad' {
    const neighbors = (this.pathfindingSystem as any)['roadSystem'].getNeighbors(coord);

    if (neighbors.length < 3) return 'none';
    if (neighbors.length === 3) return 't-junction';
    return 'crossroad'; // 4+ neighbors
  }

  private canEnterIntersection(
    car: Car,
    targetCell: GridCoord,
    direction: Direction
  ): boolean {
    const key = this.gridSystem.coordToString(targetCell);

    if (!this.intersectionQueue.has(key)) {
      this.intersectionQueue.set(key, []);
    }

    const queue = this.intersectionQueue.get(key)!;

    // Check if someone else is making a left turn at THIS intersection (where car is currently AT)
    const currentIntersectionKey = this.gridSystem.coordToString(car.currentCell);
    const leftTurningCarId = this.leftTurningCars.get(currentIntersectionKey);
    if (leftTurningCarId && leftTurningCarId !== car.id) {
      // Validate the left-turner still exists
      if (this.cars.has(leftTurningCarId)) {
        // Someone else is making a left turn - block all other cars
        if (!queue.includes(car.id)) {
          queue.push(car.id);
          car.queuedAtIntersections.add(key);  // Track this queue
        }
        return false;
      } else {
        // Left-turner no longer exists - clean up stale entry
        this.leftTurningCars.delete(currentIntersectionKey);
        // Continue processing (don't block)
      }
    }

    // Right turns have priority - can always proceed (unless blocked by active left-turner)
    const isRightTurning = this.isCarMakingRightTurn(car);
    if (isRightTurning) {
      // Right turns bypass queue - don't add to queue at all
      this.cleanupOtherQueues(car, key);
      return true;
    }

    // Check if this car is about to make a left turn
    const isLeftTurning = this.isCarMakingLeftTurn(car);

    if (isLeftTurning) {
      // Check if intersection is occupied (anyone else in queue or any occupancy)
      const isOccupied = queue.length > 0 || this.getOccupancy(targetCell) > 0;

      if (isOccupied && !queue.includes(car.id)) {
        // Intersection occupied - don't allow left turn
        queue.push(car.id);
        car.queuedAtIntersections.add(key);  // Track this queue
        return false;
      }

      if (isOccupied && queue[0] !== car.id) {
        // In queue but not first - wait
        return false;
      }

      // Safe to make left turn - mark the CURRENT intersection (where car is AT)
      const currentIntersectionKey = this.gridSystem.coordToString(car.currentCell);
      if (queue.length === 0) {
        queue.push(car.id);
        car.queuedAtIntersections.add(key);  // Track this queue
      }
      this.leftTurningCars.set(currentIntersectionKey, car.id);
      this.carLeftTurnIntersection.set(car.id, currentIntersectionKey);  // Track where this car is marked
      this.cleanupOtherQueues(car, key);
      return true;
    }

    // Not a left turn - use standard queue logic
    // Empty queue: add car and allow
    if (queue.length === 0) {
      queue.push(car.id);
      car.queuedAtIntersections.add(key);  // Track this queue
      this.cleanupOtherQueues(car, key);
      return true;
    }

    // Car is first in queue: allow
    if (queue[0] === car.id) {
      this.cleanupOtherQueues(car, key);
      return true;
    }

    // Add car to end of queue if not already present
    if (!queue.includes(car.id)) {
      queue.push(car.id);
      car.queuedAtIntersections.add(key);  // Track this queue
    }

    return false; // Only first car can enter
  }

  private exitIntersection(coord: GridCoord, carId: string): void {
    const key = this.gridSystem.coordToString(coord);
    const queue = this.intersectionQueue.get(key);

    if (!queue) return;

    const index = queue.indexOf(carId);
    if (index !== -1) {
      queue.splice(index, 1);
    }

    // Clear left-turning status for this intersection
    if (this.leftTurningCars.get(key) === carId) {
      this.leftTurningCars.delete(key);
    }

    // Clean up empty queues
    if (queue.length === 0) {
      this.intersectionQueue.delete(key);
    }
  }

  private cleanupCarFromAllQueues(car: Car): void {
    // Remove car from ALL intersection queues it's been added to
    for (const intersectionKey of car.queuedAtIntersections) {
      const queue = this.intersectionQueue.get(intersectionKey);
      if (queue) {
        const index = queue.indexOf(car.id);
        if (index !== -1) {
          queue.splice(index, 1);
        }
        // Clean up empty queues
        if (queue.length === 0) {
          this.intersectionQueue.delete(intersectionKey);
        }
      }
    }

    // Clear the car's tracking set
    car.queuedAtIntersections.clear();

    // Clean up left-turning marker if this car made one
    const leftTurnIntersection = this.carLeftTurnIntersection.get(car.id);
    if (leftTurnIntersection) {
      if (this.leftTurningCars.get(leftTurnIntersection) === car.id) {
        this.leftTurningCars.delete(leftTurnIntersection);
      }
      this.carLeftTurnIntersection.delete(car.id);
    }
  }

  private cleanupOtherQueues(car: Car, keepIntersectionKey: string): void {
    // Remove car from all queues EXCEPT the one we want to keep
    const toRemove: string[] = [];

    for (const intersectionKey of car.queuedAtIntersections) {
      if (intersectionKey !== keepIntersectionKey) {
        const queue = this.intersectionQueue.get(intersectionKey);
        if (queue) {
          const index = queue.indexOf(car.id);
          if (index !== -1) {
            queue.splice(index, 1);
          }
          if (queue.length === 0) {
            this.intersectionQueue.delete(intersectionKey);
          }
        }
        toRemove.push(intersectionKey);
      }
    }

    // Remove from tracking
    for (const key of toRemove) {
      car.queuedAtIntersections.delete(key);
    }
  }

  update(delta: number): void {
    for (const car of this.cars.values()) {
      if (car.state === 'traveling' || car.state === 'waiting' ||
          car.state === 'going_to_trip' || car.state === 'has_trip' ||
          car.state === 'returning_home' || car.state === 'paused_at_destination' ||
          car.state === 'rotating_at_destination') {
        this.moveCar(car, delta);
      }
    }
  }

  public dispatchCarForTrip(house: House, trip: Trip): Car | null {
    // Verify house can spawn car
    if (!house.canSpawnCar()) {
      return null;
    }

    // Path to destination (to pick up trip) - use trip's driveway cell position
    const path = this.pathfindingSystem.findPath(house.position, trip.destinationPosition);
    if (!path || path.length < 2) {
      return null;
    }

    // Check if starting road cell is available
    const startDirection = this.gridSystem.calculateDirection(path[0], path[1]);
    if (!this.canEnterCell(path[0], startDirection)) {
      return null; // Road blocked
    }

    // Create car
    const id = `car_${this.carIdCounter++}`;
    const worldPos = this.gridSystem.gridToWorld(house.position);
    const startPosition = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    // Car color matches house color - rectangular car viewed from above
    const carWidth = GRID_SIZE * 0.35;
    const carHeight = GRID_SIZE * 0.2;

    // Create car body (rectangle)
    const carColor = COLORS[house.color];
    const shadowOffset = 2;

    // Create shadow
    const carShadow = this.scene.add.rectangle(
      shadowOffset,
      shadowOffset,
      carWidth,
      carHeight,
      0x000000,
      0.2
    );

    const carBody = this.scene.add.rectangle(
      0,
      0,
      carWidth,
      carHeight,
      carColor
    );
    carBody.setStrokeStyle(1, darkenColor(carColor, 0.4));

    // Create headlights (two white circles at the front)
    const headlightRadius = carHeight * 0.25;
    const headlightOffset = carHeight * 0.35;  // Distance from center line
    const headlightX = carWidth / 2 - headlightRadius;  // Position at front edge

    const leftHeadlight = this.scene.add.circle(
      headlightX,
      -headlightOffset,
      headlightRadius,
      0xffffcc  // Yellowish white for headlights
    );

    const rightHeadlight = this.scene.add.circle(
      headlightX,
      headlightOffset,
      headlightRadius,
      0xffffcc  // Yellowish white for headlights
    );

    // Create container and add all parts
    const sprite = this.scene.add.container(
      startPosition.x,
      startPosition.y,
      [carShadow, carBody, leftHeadlight, rightHeadlight]
    );

    const car = new Car(
      id,
      house.color,
      startPosition,
      path[0], // startCell
      path,
      CAR_SPEED,
      sprite,
      house.id,
      trip.destinationId
    );

    // Set initial state
    car.state = 'going_to_trip';
    car.assignedTripId = trip.id;
    car.isCarryingTrip = false;

    // Set initial direction and track occupancy
    if (car.path.length > 1) {
      car.direction = this.gridSystem.calculateDirection(car.path[0], car.path[1]);
      const initialRotation = this.directionToRotation(car.direction);
      car.sprite.setRotation(initialRotation);
      car.currentRotation = initialRotation;  // Initialize for smooth rotation system
      car.targetRotation = initialRotation;
      this.incrementOccupancy(car.currentCell, car.direction);
    }

    // Register car
    this.cars.set(id, car);
    house.registerCar(id);
    this.buildingSystem.assignTrip(trip.id, id);

    console.log(`Dispatched car ${id} from ${house.color} house to pick up trip ${trip.id}`);
    console.log(`  Path length: ${path.length}, pathIndex: ${car.pathIndex}`);
    console.log(`  Trip destination: (${trip.destinationPosition.x}, ${trip.destinationPosition.y})`);
    console.log(`  First 3 waypoints: ${JSON.stringify(path.slice(0, Math.min(3, path.length)))}`);
    console.log(`  Last 3 waypoints: ${JSON.stringify(path.slice(-3))}`);
    console.log(`  Full path: ${JSON.stringify(path)}`);
    console.log(`  Path ends at destination? ${path[path.length-1].x === trip.destinationPosition.x && path[path.length-1].y === trip.destinationPosition.y}`);
    return car;
  }

  private moveCar(car: Car, delta: number): void {
    // Handle pause countdown at destination
    if (car.state === 'paused_at_destination') {
      car.pauseTimeRemaining -= delta;

      if (car.pauseTimeRemaining <= 0) {
        // Pause complete, calculate path home and start rotation
        console.log(`Car ${car.id} pause complete, preparing to rotate and head home`);

        const house = this.buildingSystem.getHousesMap().get(car.sourceHouse);
        if (!house) {
          console.error(`House ${car.sourceHouse} not found`);
          this.removeCar(car);
          return;
        }

        // Find path home from current cell (driveway)
        const pathHome = this.pathfindingSystem.findPath(car.currentCell, house.position);
        if (!pathHome || pathHome.length < 2) {
          console.warn(`Cannot find path home for car ${car.id}`);
          this.removeCar(car);
          return;
        }

        // Store path for after rotation
        car.path = pathHome;
        car.pathIndex = 1;  // Start at index 1 (car is already at pathHome[0] which is the driveway)
        console.log(`  Car ${car.id} path home set: length=${pathHome.length}, starting at index 1`);

        // Calculate exit direction (from driveway to next cell)
        const exitDirection = this.gridSystem.calculateDirection(pathHome[0], pathHome[1]);
        car.direction = exitDirection;

        // Set target rotation to face exit direction
        const targetRotation = this.directionToRotation(exitDirection);
        car.targetRotation = targetRotation;
        car.isRotating = true;

        // Transition to rotating state
        car.state = 'rotating_at_destination';

        // Clear smooth path for regeneration
        car.smoothPath = null;
        car.currentSegmentIndex = 0;
        car.segmentProgress = 0;

        console.log(`  Car ${car.id} starting rotation to face direction ${exitDirection} (${targetRotation} radians)`);
      }
      return;  // Don't move while paused
    }

    // Handle rotation at destination
    if (car.state === 'rotating_at_destination') {
      // Update rotation animation
      this.updateCarRotation(car, delta);

      // Check if rotation is complete
      if (!car.isRotating) {
        // Rotation complete, start moving
        console.log(`Car ${car.id} rotation complete, starting movement home`);
        car.state = 'has_trip';

        // Track occupancy now that we're about to move
        this.incrementOccupancy(car.currentCell, car.direction);

        console.log(`  Car ${car.id} resuming with direction ${car.direction}`);
      }
      return;  // Don't move while rotating
    }

    // Skip movement for entering/exiting states (if they still exist)
    if (car.state === 'entering_destination' || car.state === 'exiting_destination') {
      return;
    }

    // Log path progress occasionally to avoid spam
    if (Math.random() < 0.01) {
      console.log(`Car ${car.id}: pathIndex=${car.pathIndex}, pathLength=${car.path.length}, state=${car.state}`);
    }

    if (car.pathIndex >= car.path.length) {
      console.log(`!!! Car ${car.id} REACHED END OF PATH - calling handleCarArrival`);
      this.handleCarArrival(car);
      return;
    }

    // Lazy initialization of smooth path
    if (!car.smoothPath) {
      car.smoothPath = PathSmoother.buildSmoothPath(car.path, this.gridSystem);
      car.currentSegmentIndex = 0;
      car.segmentProgress = 0;
    }

    const targetGrid = car.path[car.pathIndex];

    // Calculate direction from PREVIOUS path position to TARGET
    // This gives us the direction of travel for proper lane offset
    let prevGrid: GridCoord;
    if (car.pathIndex > 0) {
      prevGrid = car.path[car.pathIndex - 1];
    } else {
      // First movement: use current cell (spawn position)
      prevGrid = car.currentCell;
    }

    const nextDirection = this.gridSystem.calculateDirection(prevGrid, targetGrid);

    // Check if we can enter the next cell with our direction
    if (!this.canEnterCell(targetGrid, nextDirection)) {
      // Only change to waiting if not in a trip-related state (preserve trip states)
      if (car.state !== 'going_to_trip' && car.state !== 'has_trip' && car.state !== 'returning_home') {
        car.state = 'waiting';
      }
      return;
    }

    // Check if trying to enter an intersection with an active left-turner
    const targetIsIntersection = this.isIntersection(targetGrid);
    if (targetIsIntersection) {
      const targetKey = this.gridSystem.coordToString(targetGrid);
      const leftTurnerAtTarget = this.leftTurningCars.get(targetKey);

      // Check if left-turner still exists and is different from this car
      if (leftTurnerAtTarget && leftTurnerAtTarget !== car.id) {
        // Validate the left-turner still exists
        if (this.cars.has(leftTurnerAtTarget)) {
          // Someone is making a left turn at target intersection - block entry
          // Only change to waiting if not in a trip-related state (preserve trip states)
          if (car.state !== 'going_to_trip' && car.state !== 'has_trip' && car.state !== 'returning_home') {
            car.state = 'waiting';
          }
          return;
        } else {
          // Left-turner no longer exists - clean up stale entry
          this.leftTurningCars.delete(targetKey);
          // Continue processing (don't block)
        }
      }
    }

    // If target is an intersection, enforce queue system for ALL cars (not just those already at intersections)
    if (targetIsIntersection && !this.canEnterIntersection(car, targetGrid, nextDirection)) {
      // Only change to waiting if not in a trip-related state (preserve trip states)
      if (car.state !== 'going_to_trip' && car.state !== 'has_trip' && car.state !== 'returning_home') {
        car.state = 'waiting';
      }
      return;
    }

    // Anticipate upcoming turns and update rotation smoothly
    this.anticipateTurn(car);
    this.updateCarRotation(car, delta);

    // Calculate target position - either from curve or straight line
    let target: { x: number; y: number };

    const currentSegment = car.smoothPath![car.currentSegmentIndex];

    if (currentSegment && currentSegment.type === 'curve') {
      // Follow pre-sampled curve points
      const points = currentSegment.interpolationPoints!;
      const pointIndex = Math.floor(car.segmentProgress * (points.length - 1));
      const curvePoint = points[Math.min(pointIndex, points.length - 1)];

      // Apply lane offset to curve point
      const laneOffset = this.gridSystem.getRightSideOffset(nextDirection);
      target = {
        x: curvePoint.x + (laneOffset.x * GRID_SIZE * 0.15), // Reduced offset for curves
        y: curvePoint.y + (laneOffset.y * GRID_SIZE * 0.15)
      };
    } else {
      // Straight-line movement with full lane offset
      const targetWorld = this.gridSystem.gridToWorld(targetGrid);
      const laneOffset = this.gridSystem.getRightSideOffset(nextDirection);
      target = {
        x: targetWorld.x + GRID_SIZE / 2 + (laneOffset.x * GRID_SIZE),
        y: targetWorld.y + GRID_SIZE / 2 + (laneOffset.y * GRID_SIZE)
      };
    }

    const dx = target.x - car.currentPosition.x;
    const dy = target.y - car.currentPosition.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance < 2) {
      // Clean up intersection queue and left-turn marker for the cell we're leaving
      if (this.isIntersection(car.currentCell)) {
        const currentKey = this.gridSystem.coordToString(car.currentCell);

        // Remove from this intersection's queue
        this.exitIntersection(car.currentCell, car.id);
        car.queuedAtIntersections.delete(currentKey);

        // Clear left-turn marker if this car set it at this intersection
        const leftTurnIntersection = this.carLeftTurnIntersection.get(car.id);
        if (leftTurnIntersection === currentKey) {
          this.leftTurningCars.delete(currentKey);
          this.carLeftTurnIntersection.delete(car.id);
        }
      }

      // Calculate entry direction to current cell (the direction we used when entering)
      // This must match the direction used when we incremented occupancy
      const entryDirectionToCurrentCell = car.pathIndex > 1
        ? this.gridSystem.calculateDirection(car.path[car.pathIndex - 2], car.currentCell)
        : car.direction;

      // Decrement occupancy on old cell with the ENTRY direction (same as when we incremented)
      if (entryDirectionToCurrentCell !== Direction.NONE) {
        this.decrementOccupancy(car.currentCell, entryDirectionToCurrentCell);
      }

      // Update current cell to the waypoint we just reached
      const reachedWaypoint = car.path[car.pathIndex];
      car.currentCell = reachedWaypoint;

      // Degrade the road we just entered
      const roadSystem = (this.pathfindingSystem as any)['roadSystem'];
      if (roadSystem && roadSystem.degradeRoad) {
        roadSystem.degradeRoad(car.currentCell);
      }

      // Calculate direction we ENTERED this cell (from previous to current)
      // This is the direction we need to track for occupancy
      const entryDirection = car.pathIndex > 0
        ? this.gridSystem.calculateDirection(car.path[car.pathIndex - 1], car.currentCell)
        : car.direction;  // Use current direction if at first waypoint

      // Move to next waypoint target
      car.pathIndex++;

      if (car.pathIndex >= car.path.length) {
        console.log(`!!! Car ${car.id} REACHED END OF PATH (after increment) - calling handleCarArrival`);
        this.handleCarArrival(car);
        return;
      }

      // Calculate direction to NEXT waypoint (for the next movement segment)
      car.direction = this.gridSystem.calculateDirection(car.currentCell, car.path[car.pathIndex]);
      // Note: Rotation is now handled smoothly by updateCarRotation(), not instantly

      // Advance to next segment in smooth path
      car.currentSegmentIndex++;
      car.segmentProgress = 0;

      // Increment occupancy with the ENTRY direction (how we entered this cell)
      this.incrementOccupancy(car.currentCell, entryDirection);
      return;
    }

    // Apply all speed reductions (congestion, turns, intersections)
    const occupancyMultiplier = this.getSpeedMultiplier(targetGrid);
    const turnMultiplier = this.getTurnSlowdownMultiplier(car);
    const intersectionMultiplier = this.getIntersectionSlowdownMultiplier(targetGrid);

    // Combine all multipliers
    const combinedMultiplier = occupancyMultiplier * turnMultiplier * intersectionMultiplier;
    const effectiveSpeed = car.speed * combinedMultiplier;
    const moveDistance = effectiveSpeed * (delta / 1000);
    const moveX = (dx / distance) * moveDistance;
    const moveY = (dy / distance) * moveDistance;

    car.currentPosition.x += moveX;
    car.currentPosition.y += moveY;
    car.sprite.setPosition(car.currentPosition.x, car.currentPosition.y);

    // Update segment progress for curves
    if (currentSegment && currentSegment.type === 'curve' && currentSegment.curveLength) {
      car.segmentProgress += moveDistance / currentSegment.curveLength;
      car.segmentProgress = Math.min(car.segmentProgress, 1.0);
    }
  }

  private handleCarArrival(car: Car): void {
    console.log(`>>> handleCarArrival called for car ${car.id}, state: ${car.state}, sourceHouse: ${car.sourceHouse}`);

    // Clean up traffic state
    if (car.direction !== Direction.NONE) {
      this.decrementOccupancy(car.currentCell, car.direction);
    }
    this.cleanupCarFromAllQueues(car);

    const house = this.buildingSystem.getHousesMap().get(car.sourceHouse);
    if (!house) {
      console.error(`>>> CRITICAL: House ${car.sourceHouse} not found! Car ${car.id} will be stuck in infinite loop!`);
      console.error(`>>> Available houses:`, Array.from(this.buildingSystem.getHousesMap().keys()));
      // MUST remove car to prevent infinite loop
      this.removeCar(car);
      return;
    }

    if (car.state === 'going_to_trip') {
      // PICKUP TRIP FLAG
      console.log(`Car ${car.id} attempting to pick up trip ${car.assignedTripId}`);
      console.log(`  Car position: (${car.currentCell.x}, ${car.currentCell.y})`);

      // Get the trip to check pickup location
      const trip = car.assignedTripId ? this.buildingSystem.getTrip(car.assignedTripId) : undefined;

      if (!trip) {
        console.error(`  Trip ${car.assignedTripId} not found! Removing car.`);
        this.removeCar(car);
        return;
      }

      console.log(`  Trip pickup location: (${trip.destinationPosition.x}, ${trip.destinationPosition.y})`);

      // Check if car is at the exact pickup location (trip.destinationPosition is now the road position)
      const isAtPickupLocation = (
        car.currentCell.x === trip.destinationPosition.x &&
        car.currentCell.y === trip.destinationPosition.y
      );

      console.log(`  At pickup location? ${isAtPickupLocation}`);

      if (isAtPickupLocation) {
        console.log(`  Car ${car.id} picked up trip successfully!`);

        // Remove trip flag visual
        this.buildingSystem.removeTrip(car.assignedTripId!);

        // Update car state and flags
        car.isCarryingTrip = true;

        // Enter pause state (no animation, just freeze at driveway)
        car.state = 'paused_at_destination';
        car.pauseTimeRemaining = 3000;  // 3 seconds

        // Snap car position to driveway cell center for visibility
        const drivewayWorldPos = this.gridSystem.gridToWorld(car.currentCell);
        car.currentPosition.x = drivewayWorldPos.x + GRID_SIZE / 2;
        car.currentPosition.y = drivewayWorldPos.y + GRID_SIZE / 2;
        car.sprite.setPosition(car.currentPosition.x, car.currentPosition.y);

        console.log(`  Car ${car.id} paused at driveway cell (${car.currentCell.x}, ${car.currentCell.y}) - snapped to center`);
      } else {
        console.warn(`  Car ${car.id} not at pickup location - removing car`);
        this.removeCar(car);
      }

    } else if (car.state === 'has_trip' || car.state === 'returning_home') {
      // DELIVERED HOME
      console.log(`Car ${car.id} returned home`);

      // Increment delivery counter
      this.deliveredCars++;
      console.log(`Trip delivered! Total deliveries: ${this.deliveredCars}`);

      // Return car to house pool
      house.carReturned(car.id);

      // Remove car from game
      this.removeCar(car);
    } else {
      // Handle unhandled states (traveling, waiting, etc.) to prevent infinite loops
      console.warn(`Car ${car.id} reached destination with unhandled state: ${car.state}. Removing car.`);
      this.removeCar(car);
    }
  }

  private removeCar(car: Car): void {
    // Clean up visuals
    car.destroy();

    // Remove from tracking
    this.cars.delete(car.id);

    // Remove from house
    const house = this.buildingSystem.getHousesMap().get(car.sourceHouse);
    if (house) {
      house.removeCar(car.id);
    }
  }

  getDeliveredCars(): number {
    return this.deliveredCars;
  }

  getActiveCars(): number {
    return this.cars.size;
  }
}
