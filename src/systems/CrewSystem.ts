import Phaser from 'phaser';
import { Crew } from '../entities/Crew';
import { RoadCrew } from '../entities/RoadCrew';
import { BuildingSystem } from './BuildingSystem';
import { PathfindingSystem } from './PathfindingSystem';
import { RoadSystem } from './RoadSystem';
import { GridSystem } from './GridSystem';
import { GridCoord, Direction } from '../types';
import { GRID_SIZE, ROAD_CREW_CONFIG, ROAD_CREW_COLOR, ROAD_DEGRADATION_CONFIG } from '../config/Constants';
import { PathSmoother } from '../utils/PathSmoother';
import { darkenColor } from '../utils/ColorUtils';

export class CrewSystem {
  private crews: Map<string, Crew>;
  private scene: Phaser.Scene;
  private buildingSystem: BuildingSystem;
  private pathfindingSystem: PathfindingSystem;
  private roadSystem: RoadSystem;
  private gridSystem: GridSystem;
  private crewIdCounter: number = 0;

  constructor(
    scene: Phaser.Scene,
    buildingSystem: BuildingSystem,
    pathfindingSystem: PathfindingSystem,
    roadSystem: RoadSystem,
    gridSystem: GridSystem
  ) {
    this.scene = scene;
    this.buildingSystem = buildingSystem;
    this.pathfindingSystem = pathfindingSystem;
    this.roadSystem = roadSystem;
    this.gridSystem = gridSystem;
    this.crews = new Map();
  }

  // Auto-dispatch crews to damaged roads
  public autoDispatchCrews(): void {
    const roadCrews = this.buildingSystem.getRoadCrews();
    const damagedRoads = this.roadSystem.getAllDamagedRoads();

    if (damagedRoads.length === 0) return;

    for (const building of roadCrews) {
      if (!building.canDispatchCrew()) continue;

      // Throttle dispatch (prevent spam)
      const now = this.scene.time.now;
      if (now - building.lastDispatchTime < ROAD_CREW_CONFIG.DISPATCH_INTERVAL) {
        continue;
      }

      // Find worst road that's reachable
      const targetRoad = this.findWorstReachableRoad(building, damagedRoads);
      if (!targetRoad) {
        continue;
      }

      // Dispatch crew
      const crew = this.dispatchCrew(building, targetRoad);
      if (crew) {
        building.lastDispatchTime = now;
        console.log(`Dispatched crew ${crew.id} to repair road at (${targetRoad.x}, ${targetRoad.y})`);
      }
    }
  }

  private findWorstReachableRoad(building: RoadCrew, damagedRoads: GridCoord[]): GridCoord | null {
    // Try roads in priority order (worst first)
    for (const road of damagedRoads) {
      // Check if road is already being repaired
      const isBeingRepaired = Array.from(this.crews.values()).some(
        crew => crew.targetRoad && crew.targetRoad.x === road.x && crew.targetRoad.y === road.y
      );

      if (isBeingRepaired) continue;

      // Check if path exists from building to road
      const path = this.pathfindingSystem.findPath(building.drivewayEdge!.cell, road);
      if (path && path.length > 0) {
        return road;
      }
    }

    return null;
  }

  private dispatchCrew(building: RoadCrew, targetRoad: GridCoord): Crew | null {
    if (!building.canDispatchCrew()) return null;

    // Find path from building driveway to target road
    const path = this.pathfindingSystem.findPath(building.drivewayEdge!.cell, targetRoad);
    if (!path || path.length < 2) {
      console.warn(`Cannot find path to damaged road at (${targetRoad.x}, ${targetRoad.y})`);
      return null;
    }

    // Create crew entity
    const id = `crew_${this.crewIdCounter++}`;
    const worldPos = this.gridSystem.gridToWorld(building.drivewayEdge!.cell);
    const startPosition = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    // Create crew visual (construction truck - rectangular with orange color)
    const truckWidth = GRID_SIZE * 0.4;
    const truckHeight = GRID_SIZE * 0.25;

    const truckBody = this.scene.add.rectangle(
      0, 0,
      truckWidth,
      truckHeight,
      ROAD_CREW_COLOR
    );
    truckBody.setStrokeStyle(2, darkenColor(ROAD_CREW_COLOR, 0.4));

    // Add warning lights (yellow circles)
    const lightRadius = truckHeight * 0.3;
    const lightLeft = this.scene.add.circle(-truckWidth * 0.2, 0, lightRadius, 0xFFFF00);
    const lightRight = this.scene.add.circle(truckWidth * 0.2, 0, lightRadius, 0xFFFF00);

    const sprite = this.scene.add.container(
      startPosition.x,
      startPosition.y,
      [truckBody, lightLeft, lightRight]
    );
    sprite.setDepth(5);  // Above roads, below buildings

    const crew = new Crew(
      id,
      startPosition,
      path[0],
      path,
      ROAD_CREW_CONFIG.CREW_SPEED,
      sprite,
      building.id
    );

    crew.state = 'traveling';
    crew.targetRoad = targetRoad;

    // Set initial direction and rotation
    if (crew.path.length > 1) {
      crew.direction = this.gridSystem.calculateDirection(crew.path[0], crew.path[1]);
      const initialRotation = this.directionToRotation(crew.direction);
      crew.sprite.setRotation(initialRotation);
      crew.currentRotation = initialRotation;
      crew.targetRotation = initialRotation;
    }

    this.crews.set(id, crew);
    building.registerCrew(id);

    return crew;
  }

  public update(delta: number): void {
    for (const crew of this.crews.values()) {
      if (crew.state === 'traveling') {
        this.moveCrew(crew, delta);
      } else if (crew.state === 'repairing') {
        this.updateRepair(crew, delta);
      } else if (crew.state === 'returning') {
        this.moveCrew(crew, delta);
        if (crew.pathIndex >= crew.path.length) {
          this.removeCrew(crew);
        }
      }
    }
  }

  private moveCrew(crew: Crew, delta: number): void {
    // Similar to TrafficSystem.moveCar() - simplified version

    if (crew.pathIndex >= crew.path.length) {
      // Reached target road - start repairing
      if (crew.state === 'traveling') {
        this.startRepair(crew);
      }
      return;
    }

    // Lazy initialization of smooth path
    if (!crew.smoothPath) {
      crew.smoothPath = PathSmoother.buildSmoothPath(crew.path, this.gridSystem);
      crew.currentSegmentIndex = 0;
      crew.segmentProgress = 0;
    }

    const targetGrid = crew.path[crew.pathIndex];
    const targetWorld = this.gridSystem.gridToWorld(targetGrid);
    const target = {
      x: targetWorld.x + GRID_SIZE / 2,
      y: targetWorld.y + GRID_SIZE / 2
    };

    const dx = target.x - crew.currentPosition.x;
    const dy = target.y - crew.currentPosition.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance < 2) {
      // Reached waypoint
      crew.currentCell = targetGrid;
      crew.pathIndex++;
      crew.currentSegmentIndex++;
      crew.segmentProgress = 0;

      if (crew.pathIndex < crew.path.length) {
        crew.direction = this.gridSystem.calculateDirection(crew.currentCell, crew.path[crew.pathIndex]);
        crew.targetRotation = this.directionToRotation(crew.direction);
      }
      return;
    }

    // Move toward target
    const moveDistance = crew.speed * (delta / 1000);
    const moveX = (dx / distance) * moveDistance;
    const moveY = (dy / distance) * moveDistance;

    crew.currentPosition.x += moveX;
    crew.currentPosition.y += moveY;
    crew.sprite.setPosition(crew.currentPosition.x, crew.currentPosition.y);

    // Update rotation
    this.updateCrewRotation(crew, delta);
  }

  private startRepair(crew: Crew): void {
    if (!crew.targetRoad) {
      this.removeCrew(crew);
      return;
    }

    crew.state = 'repairing';
    crew.repairStartTime = this.scene.time.now;

    console.log(`Crew ${crew.id} started repairing road at (${crew.targetRoad.x}, ${crew.targetRoad.y})`);
  }

  private updateRepair(crew: Crew, delta: number): void {
    if (!crew.targetRoad) {
      this.removeCrew(crew);
      return;
    }

    // Calculate repair amount based on time
    const repairAmount = (ROAD_DEGRADATION_CONFIG.REPAIR_RATE * delta) / 1000;

    // Apply repair
    const fullyRepaired = this.roadSystem.repairRoad(crew.targetRoad, repairAmount);

    // Visual feedback: pulse yellow warning lights
    const elapsed = this.scene.time.now - crew.repairStartTime;
    const pulseRate = 500; // ms per pulse
    const brightness = (Math.sin((elapsed / pulseRate) * Math.PI * 2) + 1) / 2;

    // Update light colors (assuming lights are children at indices 1 and 2)
    const lightLeft = crew.sprite.getAt(1) as Phaser.GameObjects.Circle;
    const lightRight = crew.sprite.getAt(2) as Phaser.GameObjects.Circle;

    if (lightLeft && lightRight) {
      const color = Phaser.Display.Color.Interpolate.ColorWithColor(
        Phaser.Display.Color.ValueToColor(0xFFFF00),
        Phaser.Display.Color.ValueToColor(0xFF8800),
        1,
        brightness
      );
      const hexColor = Phaser.Display.Color.GetColor(color.r, color.g, color.b);
      lightLeft.setFillStyle(hexColor);
      lightRight.setFillStyle(hexColor);
    }

    if (fullyRepaired) {
      console.log(`Crew ${crew.id} finished repairing road at (${crew.targetRoad.x}, ${crew.targetRoad.y})`);

      // Return to base
      const building = this.buildingSystem.getRoadCrewsMap().get(crew.sourceBuilding);
      if (building && building.drivewayEdge) {
        const pathHome = this.pathfindingSystem.findPath(crew.currentCell, building.drivewayEdge.cell);
        if (pathHome && pathHome.length > 0) {
          crew.path = pathHome;
          crew.pathIndex = 1;
          crew.state = 'returning';
          crew.targetRoad = null;
          crew.smoothPath = null;
          return;
        }
      }

      // Fallback: just remove crew
      this.removeCrew(crew);
    }
  }

  private removeCrew(crew: Crew): void {
    crew.destroy();
    this.crews.delete(crew.id);

    const building = this.buildingSystem.getRoadCrewsMap().get(crew.sourceBuilding);
    if (building) {
      building.removeCrew(crew.id);
    }
  }

  private directionToRotation(direction: Direction): number {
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

  private updateCrewRotation(crew: Crew, delta: number): void {
    if (Math.abs(crew.currentRotation - crew.targetRotation) < 0.01) {
      crew.currentRotation = crew.targetRotation;
      crew.sprite.setRotation(crew.currentRotation);
      return;
    }

    const diff = crew.targetRotation - crew.currentRotation;
    let normalizedDiff = diff;
    while (normalizedDiff > Math.PI) normalizedDiff -= Math.PI * 2;
    while (normalizedDiff < -Math.PI) normalizedDiff += Math.PI * 2;

    const step = crew.rotationSpeed * (delta / 1000);
    crew.currentRotation += Math.sign(normalizedDiff) * Math.min(Math.abs(normalizedDiff), step);
    crew.sprite.setRotation(crew.currentRotation);
  }

  public getActiveCrews(): number {
    return this.crews.size;
  }
}
