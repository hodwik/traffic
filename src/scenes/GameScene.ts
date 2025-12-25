import Phaser from 'phaser';
import { GridSystem } from '../systems/GridSystem';
import { RoadSystem } from '../systems/RoadSystem';
import { ResourceSystem } from '../systems/ResourceSystem';
import { BuildingSystem } from '../systems/BuildingSystem';
import { PathfindingSystem } from '../systems/PathfindingSystem';
import { TrafficSystem } from '../systems/TrafficSystem';
import { CrewSystem } from '../systems/CrewSystem';
import { Trip } from '../entities/Trip';
import { House } from '../entities/House';
import { DestinationColor, DragState, GridCoord } from '../types';
import { GRID_SIZE, GRID_WIDTH, GRID_HEIGHT, COLORS, SPAWN_INTERVALS, ROADS_PER_GRANT, ROAD_CREW_CONFIG } from '../config/Constants';

export default class GameScene extends Phaser.Scene {
  private gridSystem!: GridSystem;
  private roadSystem!: RoadSystem;
  private resourceSystem!: ResourceSystem;
  private buildingSystem!: BuildingSystem;
  private pathfindingSystem!: PathfindingSystem;
  private trafficSystem!: TrafficSystem;
  private crewSystem!: CrewSystem;
  private graphics!: Phaser.GameObjects.Graphics;
  private uiText!: Phaser.GameObjects.Text;
  private gameStartTime!: number;
  private dragState: DragState = {
    isDragging: false,
    startCell: null,
    currentCell: null,
    lastCell: null,
    isRightClick: false
  };

  constructor() {
    super({ key: 'GameScene' });
  }

  create(): void {
    this.gameStartTime = this.time.now;

    this.gridSystem = new GridSystem();
    this.roadSystem = new RoadSystem(this, this.gridSystem);
    this.resourceSystem = new ResourceSystem();
    this.pathfindingSystem = new PathfindingSystem(this.roadSystem, this.gridSystem);
    this.buildingSystem = new BuildingSystem(this, this.gridSystem, this.roadSystem, this.pathfindingSystem);
    this.trafficSystem = new TrafficSystem(
      this,
      this.buildingSystem,
      this.pathfindingSystem,
      this.gridSystem
    );
    this.roadSystem.setTrafficSystem(this.trafficSystem);

    // Register callback to clean up driveways when roads are removed
    this.roadSystem.onRoadRemoved((coord) => {
      this.buildingSystem.handleRoadRemoval(coord);
    });

    this.crewSystem = new CrewSystem(
      this,
      this.buildingSystem,
      this.pathfindingSystem,
      this.roadSystem,
      this.gridSystem
    );
    this.graphics = this.add.graphics();

    this.drawGrid();
    this.setupUI();
    this.setupInput();
    this.spawnInitialBuildings();
    this.initializeHouseCarPools();
    this.setupTripGeneration();
    this.setupProgressiveSpawning();
    this.setupRoadGrants();

    // Auto-dispatch crews every 3 seconds
    this.time.addEvent({
      delay: ROAD_CREW_CONFIG.DISPATCH_INTERVAL,
      callback: () => {
        this.crewSystem.autoDispatchCrews();
      },
      loop: true
    });

    console.log('GameScene created! Grid size:', GRID_WIDTH, 'x', GRID_HEIGHT);
    console.log('Starting roads:', this.resourceSystem.getRemainingRoads());
    console.log('Houses:', this.buildingSystem.getHouses().length);
    console.log('Destinations:', this.buildingSystem.getDestinations().length);
  }

  private setupTripGeneration(): void {
    // Trip generation timer (every 10 seconds)
    this.time.addEvent({
      delay: SPAWN_INTERVALS.TRIP || 10000,
      callback: () => {
        const trip = this.buildingSystem.generateTrip(this);
        if (trip) {
          // Try to dispatch a car for this trip
          this.tryDispatchCarForTrip(trip);
        }
      },
      loop: true
    });

    // Retry timer for unassigned trips (every 2 seconds)
    this.time.addEvent({
      delay: 2000,
      callback: () => {
        this.retryUnassignedTrips();
      },
      loop: true
    });
  }

  private tryDispatchCarForTrip(trip: Trip): boolean {
    // Get houses matching trip color
    const houses = Array.from(this.buildingSystem.getHousesMap().values())
      .filter(house => house.color === trip.color && house.canSpawnCar());

    if (houses.length === 0) {
      console.log(`No available cars for ${trip.color} trip`);
      return false;
    }

    // Sort houses by distance to destination (closest first)
    const sortedHouses = houses.sort((a, b) => {
      const distA = this.getDistance(a.position, trip.destinationPosition);
      const distB = this.getDistance(b.position, trip.destinationPosition);
      return distA - distB;
    });

    // Try each house in order until one successfully dispatches
    for (const house of sortedHouses) {
      // Dispatch car - returns null if dispatch fails (blocked road, no path, etc.)
      const car = this.trafficSystem.dispatchCarForTrip(house, trip);
      if (car !== null) {
        // Successfully dispatched from this house
        return true;
      }
      // If dispatch failed, try the next house
    }

    // No house could dispatch a car (all blocked or no paths)
    return false;
  }

  private getDistance(pos1: { x: number; y: number }, pos2: { x: number; y: number }): number {
    const dx = pos2.x - pos1.x;
    const dy = pos2.y - pos1.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private retryUnassignedTrips(): void {
    const unassignedTrips = this.buildingSystem.getAvailableTrips();

    if (unassignedTrips.length === 0) {
      return;
    }

    console.log(`Retrying ${unassignedTrips.length} unassigned trip(s)`);

    for (const trip of unassignedTrips) {
      // Check if trip has expired (60 seconds timeout)
      const tripAge = this.time.now - trip.createdAt;
      if (tripAge > 60000) {
        console.log(`Trip ${trip.id} expired after ${Math.floor(tripAge / 1000)}s`);
        this.buildingSystem.removeTrip(trip.id);
        continue;
      }

      // Add visual feedback for waiting trips (after 5 seconds)
      if (tripAge > 5000 && !trip.sprite.getData('flashing')) {
        this.addWaitingVisualFeedback(trip);
      }

      // Try to dispatch
      const success = this.tryDispatchCarForTrip(trip);
      if (success) {
        console.log(`Successfully dispatched car for trip ${trip.id} on retry`);
        // Remove flashing effect if it was added
        this.removeWaitingVisualFeedback(trip);
      }
    }
  }

  private addWaitingVisualFeedback(trip: Trip): void {
    // Mark as flashing to avoid adding multiple tweens
    trip.sprite.setData('flashing', true);

    // Animate between yellow and white
    const yellowColor = 0xFFFF00;
    const whiteColor = 0xFFFFFF;

    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
      onUpdate: (tween) => {
        const progress = tween.getValue();
        // Interpolate between yellow and white
        const color = Phaser.Display.Color.Interpolate.ColorWithColor(
          Phaser.Display.Color.ValueToColor(yellowColor),
          Phaser.Display.Color.ValueToColor(whiteColor),
          1,
          progress
        );
        const hexColor = Phaser.Display.Color.GetColor(color.r, color.g, color.b);
        this.buildingSystem.drawTripPin(trip.sprite, trip.pinCenterX, trip.pinCenterY, hexColor);
      }
    });
  }

  private removeWaitingVisualFeedback(trip: Trip): void {
    if (trip.sprite.getData('flashing')) {
      // Stop all tweens on this sprite
      this.tweens.killTweensOf(trip.sprite);
      // Redraw pin with white color
      this.buildingSystem.drawTripPin(trip.sprite, trip.pinCenterX, trip.pinCenterY, 0xffffff);
      trip.sprite.setData('flashing', false);
    }
  }

  private spawnInitialBuildings(): void {
    this.buildingSystem.spawnHouse(DestinationColor.RED);
    this.buildingSystem.spawnHouse(DestinationColor.BLUE);
    this.buildingSystem.spawnDestination(DestinationColor.RED);
    this.buildingSystem.spawnDestination(DestinationColor.BLUE);

    // Spawn Road Crew building
    const roadCrew = this.buildingSystem.spawnRoadCrew();
    if (roadCrew) {
      console.log('Spawned initial Road Crew');
    }

    // Check if any houses are now adjacent to destination/road crew driveways
    this.buildingSystem.updateHouseDriveways();
  }

  private initializeHouseCarPools(): void {
    // Initialize house car pools - each house starts with 2 available cars
    this.buildingSystem.getHousesMap().forEach(house => {
      house.availableCars = 2;  // Start with 2 available cars
      house.carIds.clear();     // No cars spawned yet
    });
  }

  private drawGrid(): void {
    this.graphics.lineStyle(1, COLORS.GRID, 0.3);
    this.graphics.setDepth(-1);  // Behind everything

    for (let x = 0; x <= GRID_WIDTH; x++) {
      const worldX = x * GRID_SIZE;
      this.graphics.lineBetween(
        worldX,
        0,
        worldX,
        GRID_HEIGHT * GRID_SIZE
      );
    }

    for (let y = 0; y <= GRID_HEIGHT; y++) {
      const worldY = y * GRID_SIZE;
      this.graphics.lineBetween(
        0,
        worldY,
        GRID_WIDTH * GRID_SIZE,
        worldY
      );
    }
  }

  private setupUI(): void {
    this.uiText = this.add.text(20, 20, '', {
      font: '16px "Comic Sans MS", "Comic Neue", cursive',
      color: '#1F2937',  // Dark gray text (revamp style)
      backgroundColor: 'rgba(255, 255, 255, 0.9)',  // White panel at 90% opacity
      padding: { x: 15, y: 12 },
      shadow: {
        offsetX: 4,
        offsetY: 4,
        color: '#1F2937',
        blur: 0,
        stroke: false,
        fill: true
      }
    });
    this.uiText.setDepth(1000);
    this.updateUI();
  }

  private updateUI(): void {
    const roads = this.resourceSystem.getRemainingRoads();
    const delivered = this.trafficSystem.getDeliveredCars();
    const active = this.trafficSystem.getActiveCars();

    const elapsed = Math.floor((this.time.now - this.gameStartTime) / 1000);
    const minutes = Math.floor(elapsed / 60);
    const seconds = elapsed % 60;
    const timeStr = `${minutes}:${seconds.toString().padStart(2, '0')}`;

    this.uiText.setText([
      `Time: ${timeStr}`,
      `Roads: ${roads}`,
      `Deliveries: ${delivered}`,
      `Active Cars: ${active}`,
      '',
      'Left-drag to place roads',
      'Right-drag to erase'
    ]);
  }

  private setupInput(): void {
    this.input.on('pointerdown', this.onDragStart, this);
    this.input.on('pointermove', this.onDragMove, this);
    this.input.on('pointerup', this.onDragEnd, this);

    // Enable right-click
    this.input.mouse?.disableContextMenu();
  }

  private onDragStart(pointer: Phaser.Input.Pointer): void {
    const worldCoord = { x: pointer.x, y: pointer.y };
    const gridCoord = this.gridSystem.worldToGrid(worldCoord);

    if (!this.gridSystem.isValidGridPosition(gridCoord)) {
      return;
    }

    const isRightClick = pointer.rightButtonDown();

    this.dragState = {
      isDragging: true,
      startCell: gridCoord,
      currentCell: gridCoord,
      lastCell: gridCoord,
      isRightClick
    };

    if (isRightClick) {
      this.removeSegmentsAtCell(gridCoord);
    } else {
      // Try placing initial cell
      this.tryPlaceSegmentFromDrag(gridCoord);
    }
  }

  private onDragMove(pointer: Phaser.Input.Pointer): void {
    if (!this.dragState.isDragging) return;

    const worldCoord = { x: pointer.x, y: pointer.y };
    const gridCoord = this.gridSystem.worldToGrid(worldCoord);

    if (!this.gridSystem.isValidGridPosition(gridCoord)) {
      return;
    }

    // Check if moved to new cell
    if (gridCoord.x === this.dragState.currentCell!.x &&
        gridCoord.y === this.dragState.currentCell!.y) {
      return;
    }

    this.dragState.currentCell = gridCoord;

    if (this.dragState.isRightClick) {
      this.removeSegmentsAtCell(gridCoord);
    } else {
      this.paintDragPath(this.dragState.lastCell!, gridCoord);
      this.dragState.lastCell = gridCoord;
    }
  }

  private onDragEnd(pointer: Phaser.Input.Pointer): void {
    this.dragState = {
      isDragging: false,
      startCell: null,
      currentCell: null,
      lastCell: null,
      isRightClick: false
    };
  }

  private paintDragPath(from: GridCoord, to: GridCoord): void {
    const path = this.calculateCardinalPath(from, to);

    for (let i = 0; i < path.length - 1; i++) {
      this.tryPlaceSegmentFromDrag(path[i], path[i + 1]);
    }
  }

  // Cardinal-only path algorithm (no diagonals)
  private calculateCardinalPath(from: GridCoord, to: GridCoord): GridCoord[] {
    const path: GridCoord[] = [];
    const dx = to.x - from.x;
    const dy = to.y - from.y;

    const stepX = dx === 0 ? 0 : (dx > 0 ? 1 : -1);
    const stepY = dy === 0 ? 0 : (dy > 0 ? 1 : -1);

    let currentX = from.x;
    let currentY = from.y;
    path.push({ x: currentX, y: currentY });

    // Move in cardinal directions only - alternate X and Y
    while (currentX !== to.x || currentY !== to.y) {
      const remainingX = Math.abs(to.x - currentX);
      const remainingY = Math.abs(to.y - currentY);

      // Prefer larger remaining distance
      if (remainingX > 0 && remainingX >= remainingY) {
        currentX += stepX;
      } else if (remainingY > 0) {
        currentY += stepY;
      } else {
        currentX += stepX;
      }

      path.push({ x: currentX, y: currentY });
    }

    return path;
  }

  private tryPlaceSegmentFromDrag(from: GridCoord, to?: GridCoord): void {
    if (!to) {
      // Just placing initial cell
      return;
    }

    if (!this.resourceSystem.canAffordRoad()) {
      return;
    }

    if (this.resourceSystem.consumeRoad()) {
      if (this.roadSystem.placeRoadSegment(from, to)) {
        this.updateUI();
        // Check if any houses now have adjacent roads and add driveways
        this.buildingSystem.updateHouseDriveways();
      }
    }
  }

  private removeSegmentsAtCell(coord: GridCoord): void {
    const key = this.gridSystem.coordToString(coord);
    const road = (this.roadSystem as any).roads.get(key);

    if (!road) return;

    const segmentIds = [...road.segments];

    for (const segmentId of segmentIds) {
      (this.roadSystem as any).removeSegment(segmentId);
    }

    this.updateUI();
  }

  private tryPlaceRoad(coord: { x: number; y: number }): void {
    if (!this.resourceSystem.canAffordRoad()) {
      console.log('Out of roads!');
      return;
    }

    const canPlace = this.roadSystem.canPlaceRoad(coord);
    if (!canPlace.valid) {
      console.log('Cannot place road:', canPlace.reason);
      this.showFeedback(coord, false, canPlace.reason);
      return;
    }

    if (this.resourceSystem.consumeRoad()) {
      if (this.roadSystem.placeRoad(coord)) {
        console.log('Road placed at', coord);
        this.showFeedback(coord, true);
        this.updateUI();
        // Check if any houses now have adjacent roads and add driveways
        this.buildingSystem.updateHouseDriveways();
      }
    }
  }

  private showFeedback(coord: { x: number; y: number }, success: boolean, message?: string): void {
    const worldPos = this.gridSystem.gridToWorld(coord);
    const color = success ? 0x00ff00 : 0xff0000;

    this.graphics.fillStyle(color, 0.3);
    this.graphics.fillRect(
      worldPos.x,
      worldPos.y,
      GRID_SIZE,
      GRID_SIZE
    );

    if (message && !success) {
      const text = this.add.text(
        worldPos.x + GRID_SIZE / 2,
        worldPos.y + GRID_SIZE / 2,
        message,
        {
          font: '12px monospace',
          color: '#ffffff',
          backgroundColor: '#ff0000',
          padding: { x: 4, y: 2 }
        }
      );
      text.setOrigin(0.5);
      text.setDepth(1000);

      this.time.delayedCall(1500, () => text.destroy());
    }

    this.time.delayedCall(200, () => {
      this.graphics.clear();
      this.drawGrid();
    });
  }

  private setupProgressiveSpawning(): void {
    let houseCount = 2;
    let colorIndex = 2;

    this.time.addEvent({
      delay: SPAWN_INTERVALS.HOUSE,
      callback: () => {
        if (houseCount >= 12) return;

        const colors = [
          DestinationColor.RED,
          DestinationColor.BLUE,
          DestinationColor.GREEN,
          DestinationColor.PURPLE
        ];

        const color = colors[colorIndex % colors.length];
        this.buildingSystem.spawnHouse(color);
        houseCount++;
        colorIndex++;

        this.checkAndSpawnDestinations();
      },
      loop: true
    });
  }

  private checkAndSpawnDestinations(): void {
    const colors = [
      DestinationColor.RED,
      DestinationColor.BLUE,
      DestinationColor.GREEN,
      DestinationColor.PURPLE
    ];

    for (const color of colors) {
      const houses = this.buildingSystem.getHousesByColor(color);
      const dests = this.buildingSystem.getDestinationsByColor(color);

      if (houses.length >= 3 && dests.length < 2) {
        this.buildingSystem.spawnDestination(color);
        console.log(`Auto-spawned ${color} destination`);
      }
    }
  }

  private setupRoadGrants(): void {
    this.time.addEvent({
      delay: SPAWN_INTERVALS.ROAD_GRANT,
      callback: () => {
        this.resourceSystem.addRoads(ROADS_PER_GRANT);
        console.log(`Road grant! +${ROADS_PER_GRANT} roads`);

        this.tweens.add({
          targets: this.uiText,
          scaleX: 1.1,
          scaleY: 1.1,
          duration: 200,
          yoyo: true,
          ease: 'Sine.easeInOut'
        });
      },
      loop: true
    });
  }

  update(time: number, delta: number): void {
    this.trafficSystem.update(delta);
    this.crewSystem.update(delta);
    this.roadSystem.updateRoadVisuals();
    this.updateUI();
  }
}
