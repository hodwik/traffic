import Phaser from 'phaser';
import { GridCoord, DestinationColor, Direction } from '../types';
import { House } from '../entities/House';
import { Destination } from '../entities/Destination';
import { RoadCrew } from '../entities/RoadCrew';
import { Trip } from '../entities/Trip';
import { GridSystem } from './GridSystem';
import { RoadSystem } from './RoadSystem';
import { PathfindingSystem } from './PathfindingSystem';
import { GRID_SIZE, COLORS, HOUSE_COLOR, ROAD_CREW_COLOR, ROAD_STYLE } from '../config/Constants';
import { darkenColor } from '../utils/ColorUtils';

export class BuildingSystem {
  private houses: Map<string, House>;
  private destinations: Map<string, Destination>;
  private roadCrews: Map<string, RoadCrew>;
  private trips: Map<string, Trip>;
  private occupiedCells: Set<string>;
  private scene: Phaser.Scene;
  private gridSystem: GridSystem;
  private roadSystem: RoadSystem;
  private pathfindingSystem: PathfindingSystem;
  private buildingIdCounter: number = 0;
  private tripIdCounter: number = 0;
  // Track house metadata for retroactive driveway updates
  private houseMetadata: Map<string, {
    sprite: Phaser.GameObjects.Graphics;
    drivewayGraphics: Phaser.GameObjects.Graphics | null;
    position: GridCoord;
    adjacentRoadDir: Direction | null;
    cellCenter: { x: number; y: number };
  }> = new Map();

  constructor(scene: Phaser.Scene, gridSystem: GridSystem, roadSystem: RoadSystem, pathfindingSystem: PathfindingSystem) {
    this.scene = scene;
    this.gridSystem = gridSystem;
    this.roadSystem = roadSystem;
    this.pathfindingSystem = pathfindingSystem;
    this.houses = new Map();
    this.destinations = new Map();
    this.roadCrews = new Map();
    this.trips = new Map();
    this.occupiedCells = new Set();
  }

  public handleRoadRemoval(roadCoord: GridCoord): void {
    this.cleanupHouseDriveways(roadCoord);
    this.cleanupBuildingDrivewayCells(roadCoord);
  }

  private cleanupHouseDriveways(roadCoord: GridCoord): void {
    for (const [houseId, metadata] of this.houseMetadata.entries()) {
      if (!metadata.adjacentRoadDir || metadata.adjacentRoadDir === Direction.NONE) {
        continue;
      }

      const adjacentRoadCell = this.getAdjacentRoadCell(
        metadata.position,
        metadata.adjacentRoadDir
      );

      if (adjacentRoadCell.x === roadCoord.x && adjacentRoadCell.y === roadCoord.y) {
        // Destroy driveway graphics
        if (metadata.drivewayGraphics) {
          metadata.drivewayGraphics.destroy();
          metadata.drivewayGraphics = null;
        }

        // Clear driveway metadata
        metadata.adjacentRoadDir = null;

        // Reset cellCenter to original position (remove 8px shift)
        const worldPos = this.gridSystem.gridToWorld(metadata.position);
        metadata.cellCenter = {
          x: worldPos.x + GRID_SIZE / 2,
          y: worldPos.y + GRID_SIZE / 2
        };
      }
    }
  }

  private cleanupBuildingDrivewayCells(roadCoord: GridCoord): void {
    // Check destinations
    for (const destination of this.destinations.values()) {
      if (!destination.drivewayEdge) continue;

      const drivewayCell = destination.drivewayEdge.cell;
      const adjacentRoad = this.getAdjacentCellFromDriveway(
        drivewayCell,
        destination.drivewayEdge.direction
      );

      if (adjacentRoad.x === roadCoord.x && adjacentRoad.y === roadCoord.y) {
        // Driveway cell remains as road but connection is broken
        // RoadSystem adjacency list cleanup handles disconnection
      }
    }

    // Check road crews
    for (const roadCrew of this.roadCrews.values()) {
      if (!roadCrew.drivewayEdge) continue;

      const drivewayCell = roadCrew.drivewayEdge.cell;
      const adjacentRoad = this.getAdjacentCellFromDriveway(
        drivewayCell,
        roadCrew.drivewayEdge.direction
      );

      if (adjacentRoad.x === roadCoord.x && adjacentRoad.y === roadCoord.y) {
        // Same handling as destinations
      }
    }
  }

  private getAdjacentRoadCell(housePos: GridCoord, direction: Direction): GridCoord {
    const directionOffsets: Record<Direction, { dx: number; dy: number }> = {
      [Direction.NORTH]: { dx: 0, dy: -1 },
      [Direction.SOUTH]: { dx: 0, dy: 1 },
      [Direction.EAST]: { dx: 1, dy: 0 },
      [Direction.WEST]: { dx: -1, dy: 0 },
      [Direction.NE]: { dx: 1, dy: -1 },
      [Direction.NW]: { dx: -1, dy: -1 },
      [Direction.SE]: { dx: 1, dy: 1 },
      [Direction.SW]: { dx: -1, dy: 1 },
      [Direction.NONE]: { dx: 0, dy: 0 }
    };

    const offset = directionOffsets[direction];
    return {
      x: housePos.x + offset.dx,
      y: housePos.y + offset.dy
    };
  }

  private getAdjacentCellFromDriveway(
    drivewayCell: GridCoord,
    direction: 'north' | 'south' | 'east' | 'west'
  ): GridCoord {
    switch (direction) {
      case 'north': return { x: drivewayCell.x, y: drivewayCell.y - 1 };
      case 'south': return { x: drivewayCell.x, y: drivewayCell.y + 1 };
      case 'east': return { x: drivewayCell.x + 1, y: drivewayCell.y };
      case 'west': return { x: drivewayCell.x - 1, y: drivewayCell.y };
    }
  }

  spawnHouse(color: DestinationColor): House | null {
    const position = this.findValidSpawnLocation();
    if (!position) {
      console.warn('No valid spawn location for house');
      return null;
    }

    const id = `house_${this.buildingIdCounter++}`;
    const worldPos = this.gridSystem.gridToWorld(position);
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    // Port from revamp: 40x40px beige building with driveways
    const buildingSize = 40;
    const graphics = this.scene.add.graphics();

    // Find adjacent road in 8 directions (cardinal priority)
    const directions = [
      { dir: Direction.NORTH, dx: 0, dy: -1 },
      { dir: Direction.SOUTH, dx: 0, dy: 1 },
      { dir: Direction.EAST, dx: 1, dy: 0 },
      { dir: Direction.WEST, dx: -1, dy: 0 },
      { dir: Direction.NE, dx: 1, dy: -1 },
      { dir: Direction.NW, dx: -1, dy: -1 },
      { dir: Direction.SE, dx: 1, dy: 1 },
      { dir: Direction.SW, dx: -1, dy: 1 }
    ];

    let adjacentRoadDir: Direction | null = null;
    let adjacentRoadOffset: { dx: number; dy: number } | null = null;

    // Prioritize cardinal directions
    for (const d of directions.slice(0, 4)) {
      const neighbor = { x: position.x + d.dx, y: position.y + d.dy };
      if (this.roadSystem.hasRoad(neighbor)) {
        adjacentRoadDir = d.dir;
        adjacentRoadOffset = { dx: d.dx, dy: d.dy };
        break;
      }
    }

    // Fall back to diagonals if no cardinal found
    if (!adjacentRoadDir) {
      for (const d of directions.slice(4)) {
        const neighbor = { x: position.x + d.dx, y: position.y + d.dy };
        if (this.roadSystem.hasRoad(neighbor)) {
          adjacentRoadDir = d.dir;
          adjacentRoadOffset = { dx: d.dx, dy: d.dy };
          break;
        }
      }
    }

    // Apply 8px shift toward adjacent road
    if (adjacentRoadOffset) {
      const shiftAmount = 8;
      cellCenter.x += adjacentRoadOffset.dx * shiftAmount;
      cellCenter.y += adjacentRoadOffset.dy * shiftAmount;
    }

    // Create separate graphics for driveway (rendered below building)
    let drivewayGraphics: Phaser.GameObjects.Graphics | null = null;
    if (adjacentRoadDir !== null && adjacentRoadDir !== Direction.NONE) {
      drivewayGraphics = this.scene.add.graphics();
      this.createHouseDriveway(drivewayGraphics, cellCenter, worldPos, adjacentRoadDir, buildingSize);
      drivewayGraphics.setDepth(-1);  // Render below building
    }

    // Draw 40x40px building with 4px dark border, colored to match car/destination
    const houseColor = COLORS[color];
    const buildingX = cellCenter.x - buildingSize / 2;
    const buildingY = cellCenter.y - buildingSize / 2;
    const shadowOffset = 2;

    // Draw shadow
    graphics.fillStyle(0x000000, 0.2);
    graphics.fillRect(buildingX + shadowOffset, buildingY + shadowOffset, buildingSize, buildingSize);

    // Draw main building
    graphics.lineStyle(4, darkenColor(houseColor, 0.4));
    graphics.fillStyle(houseColor);
    graphics.fillRect(buildingX, buildingY, buildingSize, buildingSize);
    graphics.strokeRect(buildingX, buildingY, buildingSize, buildingSize);
    graphics.setDepth(0);  // Building at base depth

    // Decorative trees removed per user request
    // this.drawTrees(graphics, cellCenter.x, cellCenter.y, buildingSize);

    const house = new House(id, position, color, graphics as any);
    this.houses.set(id, house);

    // Store house metadata for retroactive driveway updates
    this.houseMetadata.set(id, {
      sprite: graphics,
      drivewayGraphics,
      position,
      adjacentRoadDir,
      cellCenter
    });

    const key = this.gridSystem.coordToString(position);
    this.occupiedCells.add(key);
    this.roadSystem.markCellOccupied(position);

    console.log(`Spawned ${color} house at`, position);
    return house;
  }

  spawnDestination(color: DestinationColor): Destination | null {
    // Find 2x2 valid spawn location
    const position = this.findValid2x2SpawnLocation();
    if (!position) {
      console.warn('No valid 2x2 spawn location for destination');
      return null;
    }

    const id = `dest_${this.buildingIdCounter++}`;
    const worldPos = this.gridSystem.gridToWorld(position);

    // Randomly assign driveway edge
    const drivewayEdge = this.randomDrivewayEdge(position);

    // Create building with architectural top-down view
    const buildingWidth = GRID_SIZE * 2;
    const buildingHeight = GRID_SIZE * 2;
    const centerX = worldPos.x + GRID_SIZE;
    const centerY = worldPos.y + GRID_SIZE;

    // 1. Interior floor (filled) - almost fills all 4 tiles
    const shadowOffset = 2;
    const floorContraction = 4;  // 2px on each edge

    // Draw shadow
    const shadow = this.scene.add.rectangle(
      centerX + shadowOffset,
      centerY + shadowOffset,
      buildingWidth * 0.97 - floorContraction,
      buildingHeight * 0.97 - floorContraction,
      0x000000,
      0.2
    );
    shadow.setDepth(-1);  // Shadow below floor

    const floor = this.scene.add.rectangle(
      centerX, centerY,
      buildingWidth * 0.97 - floorContraction,     // Contracted by 2px on each edge
      buildingHeight * 0.97 - floorContraction,
      COLORS[color],
      1.0                       // Fully opaque
    );
    floor.setDepth(0);  // Floor at base level

    // 2. Create house-style border with darkened destination color
    const borderGraphics = this.scene.add.graphics();
    const borderThickness = 8;
    const destinationColor = COLORS[color];
    const borderColor = darkenColor(destinationColor, 0.4);

    // Match border to floor dimensions and position
    const floorSize = buildingWidth * 0.97 - floorContraction;
    const borderX = centerX - floorSize / 2;
    const borderY = centerY - floorSize / 2;

    // Draw continuous border (no driveway opening)
    borderGraphics.lineStyle(borderThickness, borderColor);
    borderGraphics.strokeRect(
      borderX,
      borderY,
      floorSize,
      floorSize
    );
    borderGraphics.setDepth(1);

    // Add gray driveway entrance indicator
    const drivewayIndicatorSize = 40;
    const relativeX = drivewayEdge.cell.x - position.x;
    const relativeY = drivewayEdge.cell.y - position.y;

    let drivewayIndicator: Phaser.GameObjects.Rectangle;

    if (drivewayEdge.direction === 'north') {
      const indicatorX = worldPos.x + (relativeX === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      drivewayIndicator = this.scene.add.rectangle(
        indicatorX,
        borderY,
        drivewayIndicatorSize,
        borderThickness,
        ROAD_STYLE.ROAD_COLOR
      );
    } else if (drivewayEdge.direction === 'south') {
      const indicatorX = worldPos.x + (relativeX === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      drivewayIndicator = this.scene.add.rectangle(
        indicatorX,
        borderY + floorSize,
        drivewayIndicatorSize,
        borderThickness,
        ROAD_STYLE.ROAD_COLOR
      );
    } else if (drivewayEdge.direction === 'west') {
      const indicatorY = worldPos.y + (relativeY === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      drivewayIndicator = this.scene.add.rectangle(
        borderX,
        indicatorY,
        borderThickness,
        drivewayIndicatorSize,
        ROAD_STYLE.ROAD_COLOR
      );
    } else { // east
      const indicatorY = worldPos.y + (relativeY === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      drivewayIndicator = this.scene.add.rectangle(
        borderX + floorSize,
        indicatorY,
        borderThickness,
        drivewayIndicatorSize,
        ROAD_STYLE.ROAD_COLOR
      );
    }
    drivewayIndicator.setDepth(2);  // Above border

    // 3. Group all elements
    const sprite = this.scene.add.container(0, 0, [shadow, floor, borderGraphics, drivewayIndicator]);
    sprite.setDepth(10);  // Ensure destinations render above roads (roads are at depth 0)

    const destination = new Destination(id, position, color, sprite, drivewayEdge);
    this.destinations.set(id, destination);

    // Mark all 4 cells as occupied (for spawn prevention)
    for (let dx = 0; dx < 2; dx++) {
      for (let dy = 0; dy < 2; dy++) {
        const cell = { x: position.x + dx, y: position.y + dy };
        const key = this.gridSystem.coordToString(cell);
        this.occupiedCells.add(key);

        // Mark occupied EXCEPT for the driveway cell (it will be a road)
        const isDriveway = (cell.x === drivewayEdge.cell.x && cell.y === drivewayEdge.cell.y);
        if (!isDriveway) {
          this.roadSystem.markCellOccupied(cell);
        }
      }
    }

    // ALWAYS create driveway cell as a road, even if no adjacent road exists yet
    this.roadSystem.ensureRoadCell(drivewayEdge.cell);

    // Verify the driveway was registered as a road
    const isDrivewayRoad = this.roadSystem.hasRoad(drivewayEdge.cell);
    console.log(`Driveway cell (${drivewayEdge.cell.x},${drivewayEdge.cell.y}) registered as road: ${isDrivewayRoad}`);

    // Connect to adjacent road if one exists
    const adjacentRoad = this.findRoadAtDriveway(destination);
    if (adjacentRoad) {
      this.roadSystem.connectCells(drivewayEdge.cell, adjacentRoad);
      console.log(`Connected driveway (${drivewayEdge.cell.x}, ${drivewayEdge.cell.y}) to adjacent road (${adjacentRoad.x}, ${adjacentRoad.y})`);
    } else {
      console.warn(`No adjacent road found for driveway at destination ${id} - driveway created but not connected`);
    }

    console.log(`Spawned ${color} destination at`, position, `with driveway at ${drivewayEdge.direction} of cell (${drivewayEdge.cell.x}, ${drivewayEdge.cell.y})`);
    return destination;
  }

  spawnRoadCrew(): RoadCrew | null {
    const position = this.findValid2x2SpawnLocation();
    if (!position) {
      console.warn('No valid 2x2 spawn location for Road Crew');
      return null;
    }

    const id = `roadcrew_${this.buildingIdCounter++}`;
    const worldPos = this.gridSystem.gridToWorld(position);
    const drivewayEdge = this.randomDrivewayEdge(position);

    const buildingWidth = GRID_SIZE * 2;
    const buildingHeight = GRID_SIZE * 2;
    const centerX = worldPos.x + GRID_SIZE;
    const centerY = worldPos.y + GRID_SIZE;

    // 1. Interior floor (orange) - similar to destinations
    const shadowOffset = 2;
    const floorContraction = 4;

    // Draw shadow
    const shadow = this.scene.add.rectangle(
      centerX + shadowOffset,
      centerY + shadowOffset,
      buildingWidth * 0.97 - floorContraction,
      buildingHeight * 0.97 - floorContraction,
      0x000000,
      0.2
    );
    shadow.setDepth(-1);

    const floor = this.scene.add.rectangle(
      centerX, centerY,
      buildingWidth * 0.97 - floorContraction,
      buildingHeight * 0.97 - floorContraction,
      ROAD_CREW_COLOR,
      1.0
    );
    floor.setDepth(0);

    // 2. Create dark orange border
    const borderGraphics = this.scene.add.graphics();
    const borderThickness = 8;
    const borderColor = darkenColor(ROAD_CREW_COLOR, 0.4);

    // Match border to floor dimensions and position
    const floorSize = buildingWidth * 0.97 - floorContraction;
    const borderX = centerX - floorSize / 2;
    const borderY = centerY - floorSize / 2;

    borderGraphics.lineStyle(borderThickness, borderColor);
    borderGraphics.strokeRect(
      borderX,
      borderY,
      floorSize,
      floorSize
    );
    borderGraphics.setDepth(1);

    // Add gray driveway entrance indicator
    const drivewayIndicatorSize = 40;
    const relativeX = drivewayEdge.cell.x - position.x;
    const relativeY = drivewayEdge.cell.y - position.y;

    let drivewayIndicator: Phaser.GameObjects.Rectangle;

    if (drivewayEdge.direction === 'north') {
      const indicatorX = worldPos.x + (relativeX === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      drivewayIndicator = this.scene.add.rectangle(
        indicatorX,
        borderY,
        drivewayIndicatorSize,
        borderThickness,
        ROAD_STYLE.ROAD_COLOR
      );
    } else if (drivewayEdge.direction === 'south') {
      const indicatorX = worldPos.x + (relativeX === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      drivewayIndicator = this.scene.add.rectangle(
        indicatorX,
        borderY + floorSize,
        drivewayIndicatorSize,
        borderThickness,
        ROAD_STYLE.ROAD_COLOR
      );
    } else if (drivewayEdge.direction === 'west') {
      const indicatorY = worldPos.y + (relativeY === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      drivewayIndicator = this.scene.add.rectangle(
        borderX,
        indicatorY,
        borderThickness,
        drivewayIndicatorSize,
        ROAD_STYLE.ROAD_COLOR
      );
    } else { // east
      const indicatorY = worldPos.y + (relativeY === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      drivewayIndicator = this.scene.add.rectangle(
        borderX + floorSize,
        indicatorY,
        borderThickness,
        drivewayIndicatorSize,
        ROAD_STYLE.ROAD_COLOR
      );
    }
    drivewayIndicator.setDepth(2);

    // 3. Draw warning triangle symbol
    const symbolGraphics = this.scene.add.graphics();
    const symbolSize = floorSize * 0.25;
    const symbolOffsetY = 0;

    // Draw shadow for triangle
    symbolGraphics.lineStyle(5, 0x000000, 0.3);
    symbolGraphics.beginPath();
    symbolGraphics.moveTo(centerX + shadowOffset, centerY + symbolOffsetY - symbolSize + shadowOffset);
    symbolGraphics.lineTo(centerX - symbolSize + shadowOffset, centerY + symbolOffsetY + symbolSize + shadowOffset);
    symbolGraphics.lineTo(centerX + symbolSize + shadowOffset, centerY + symbolOffsetY + symbolSize + shadowOffset);
    symbolGraphics.closePath();
    symbolGraphics.strokePath();

    // Draw white triangle outline
    symbolGraphics.lineStyle(5, 0xFFFFFF);
    symbolGraphics.beginPath();
    symbolGraphics.moveTo(centerX, centerY + symbolOffsetY - symbolSize);
    symbolGraphics.lineTo(centerX - symbolSize, centerY + symbolOffsetY + symbolSize);
    symbolGraphics.lineTo(centerX + symbolSize, centerY + symbolOffsetY + symbolSize);
    symbolGraphics.closePath();
    symbolGraphics.strokePath();

    // Draw shadow for exclamation mark
    symbolGraphics.lineStyle(4, 0x000000, 0.3);
    symbolGraphics.beginPath();
    symbolGraphics.moveTo(centerX + shadowOffset, centerY + symbolOffsetY - symbolSize * 0.3 + shadowOffset);
    symbolGraphics.lineTo(centerX + shadowOffset, centerY + symbolOffsetY + symbolSize * 0.2 + shadowOffset);
    symbolGraphics.strokePath();
    symbolGraphics.fillStyle(0x000000, 0.3);
    symbolGraphics.fillCircle(centerX + shadowOffset, centerY + symbolOffsetY + symbolSize * 0.5 + shadowOffset, 3);

    // Draw white exclamation mark
    symbolGraphics.lineStyle(4, 0xFFFFFF);
    symbolGraphics.beginPath();
    symbolGraphics.moveTo(centerX, centerY + symbolOffsetY - symbolSize * 0.3);
    symbolGraphics.lineTo(centerX, centerY + symbolOffsetY + symbolSize * 0.2);
    symbolGraphics.strokePath();
    symbolGraphics.fillStyle(0xFFFFFF);
    symbolGraphics.fillCircle(centerX, centerY + symbolOffsetY + symbolSize * 0.5, 3);

    symbolGraphics.setDepth(3);

    const sprite = this.scene.add.container(0, 0, [shadow, floor, borderGraphics, drivewayIndicator, symbolGraphics]);
    sprite.setDepth(10);

    const roadCrew = new RoadCrew(id, position, sprite, drivewayEdge);
    this.roadCrews.set(id, roadCrew);

    // Mark cells occupied
    for (let dx = 0; dx < 2; dx++) {
      for (let dy = 0; dy < 2; dy++) {
        const cell = { x: position.x + dx, y: position.y + dy };
        this.occupiedCells.add(this.gridSystem.coordToString(cell));

        const isDriveway = (cell.x === drivewayEdge.cell.x && cell.y === drivewayEdge.cell.y);
        if (!isDriveway) {
          this.roadSystem.markCellOccupied(cell);
        }
      }
    }

    this.roadSystem.ensureRoadCell(drivewayEdge.cell);

    const adjacentRoad = this.findRoadAtDrivewayGeneric(roadCrew.drivewayEdge!);
    if (adjacentRoad) {
      this.roadSystem.connectCells(drivewayEdge.cell, adjacentRoad);
      console.log(`Connected Road Crew driveway (${drivewayEdge.cell.x}, ${drivewayEdge.cell.y}) to road (${adjacentRoad.x}, ${adjacentRoad.y})`);
    }

    console.log('Spawned Road Crew at', position);
    return roadCrew;
  }

  private createHouseDriveway(
    graphics: Phaser.GameObjects.Graphics,
    cellCenter: { x: number; y: number },
    worldPos: { x: number; y: number },
    adjacentRoadDir: Direction,
    buildingSize: number
  ): void {
    const drivewayWidth = 32;  // Half cell size
    const roadGray = 0x6B7280;
    const drivewayExtension = 8;  // Extend 8px into building to eliminate gaps
    const shiftAmount = 8;  // Amount houses shift toward adjacent roads

    // Calculate dynamic driveway length from house center to road center
    // Distance from center to center accounting for house shift toward road
    // Formula: GRID_SIZE - shiftAmount = 64 - 8 = 56px
    const drivewayLength = GRID_SIZE - shiftAmount;

    // No border on driveways
    graphics.fillStyle(roadGray);

    let dwX, dwY, dwWidth, dwHeight;

    switch (adjacentRoadDir) {
      case Direction.NORTH:
        dwX = cellCenter.x - drivewayWidth / 2;
        dwY = cellCenter.y - drivewayLength;  // Start from road center, extend to house center
        dwWidth = drivewayWidth;
        dwHeight = drivewayLength;
        break;
      case Direction.SOUTH:
        dwX = cellCenter.x - drivewayWidth / 2;
        dwY = cellCenter.y;  // Start from house center, extend to road center
        dwWidth = drivewayWidth;
        dwHeight = drivewayLength;
        break;
      case Direction.EAST:
        dwX = cellCenter.x;  // Start from house center, extend to road center
        dwY = cellCenter.y - drivewayWidth / 2;
        dwWidth = drivewayLength;
        dwHeight = drivewayWidth;
        break;
      case Direction.WEST:
        dwX = cellCenter.x - drivewayLength;  // Start from road center, extend to house center
        dwY = cellCenter.y - drivewayWidth / 2;
        dwWidth = drivewayLength;
        dwHeight = drivewayWidth;
        break;
      case Direction.NE:
      case Direction.NW:
      case Direction.SE:
      case Direction.SW:
        // Use diagonal driveway helper
        this.drawDiagonalDriveway(graphics, cellCenter.x, cellCenter.y, adjacentRoadDir, buildingSize);
        dwX = dwY = dwWidth = dwHeight = 0;  // Skip rectangle drawing
        break;
      default:
        dwX = dwY = dwWidth = dwHeight = 0;
    }

    if (dwWidth > 0 && dwHeight > 0) {
      graphics.fillRect(dwX, dwY, dwWidth, dwHeight);
      // No stroke - removed for clean appearance
    }
  }

  /**
   * Check all houses without driveways and add driveways if roads are built nearby.
   * Called whenever roads are added to the game.
   */
  public updateHouseDriveways(): void {
    const buildingSize = 40;

    // Check each house tracked in metadata
    for (const [houseId, metadata] of this.houseMetadata.entries()) {
      // Skip houses that already have driveways
      if (metadata.adjacentRoadDir !== null && metadata.adjacentRoadDir !== Direction.NONE) {
        continue;
      }

      // Check for adjacent roads in 8 directions (cardinal priority)
      const directions = [
        { dir: Direction.NORTH, dx: 0, dy: -1 },
        { dir: Direction.SOUTH, dx: 0, dy: 1 },
        { dir: Direction.EAST, dx: 1, dy: 0 },
        { dir: Direction.WEST, dx: -1, dy: 0 },
        { dir: Direction.NE, dx: 1, dy: -1 },
        { dir: Direction.NW, dx: -1, dy: -1 },
        { dir: Direction.SE, dx: 1, dy: 1 },
        { dir: Direction.SW, dx: -1, dy: 1 }
      ];

      let newAdjacentRoadDir: Direction | null = null;
      let adjacentRoadOffset: { dx: number; dy: number } | null = null;

      // Prioritize cardinal directions
      for (const d of directions.slice(0, 4)) {
        const neighbor = { x: metadata.position.x + d.dx, y: metadata.position.y + d.dy };
        if (this.roadSystem.hasRoad(neighbor)) {
          newAdjacentRoadDir = d.dir;
          adjacentRoadOffset = { dx: d.dx, dy: d.dy };
          break;
        }
      }

      // Fall back to diagonals if no cardinal found
      if (!newAdjacentRoadDir) {
        for (const d of directions.slice(4)) {
          const neighbor = { x: metadata.position.x + d.dx, y: metadata.position.y + d.dy };
          if (this.roadSystem.hasRoad(neighbor)) {
            newAdjacentRoadDir = d.dir;
            adjacentRoadOffset = { dx: d.dx, dy: d.dy };
            break;
          }
        }
      }

      // If we found a road, add the driveway
      if (newAdjacentRoadDir !== null && newAdjacentRoadDir !== Direction.NONE) {
        // Calculate updated cellCenter with shift
        const worldPos = this.gridSystem.gridToWorld(metadata.position);
        const cellCenter = {
          x: worldPos.x + GRID_SIZE / 2,
          y: worldPos.y + GRID_SIZE / 2
        };

        if (adjacentRoadOffset) {
          const shiftAmount = 8;
          cellCenter.x += adjacentRoadOffset.dx * shiftAmount;
          cellCenter.y += adjacentRoadOffset.dy * shiftAmount;
        }

        // Create separate graphics object for driveway (rendered below building)
        const drivewayGraphics = this.scene.add.graphics();
        this.createHouseDriveway(drivewayGraphics, cellCenter, worldPos, newAdjacentRoadDir, buildingSize);
        drivewayGraphics.setDepth(-1);  // Render below building

        // Update metadata
        metadata.drivewayGraphics = drivewayGraphics;
        metadata.adjacentRoadDir = newAdjacentRoadDir;
        metadata.cellCenter = cellCenter;

        console.log(`Added driveway to house ${houseId} at position (${metadata.position.x}, ${metadata.position.y}) facing ${newAdjacentRoadDir}`);
      }
    }
  }

  private findValidSpawnLocation(): GridCoord | null {
    const maxAttempts = 100;
    for (let i = 0; i < maxAttempts; i++) {
      const x = Phaser.Math.Between(0, this.gridSystem['gridWidth'] - 1);
      const y = Phaser.Math.Between(0, this.gridSystem['gridHeight'] - 1);
      const coord = { x, y };
      const key = this.gridSystem.coordToString(coord);

      // Check: not occupied, not a road, and not adjacent to a driveway
      if (!this.occupiedCells.has(key) &&
          !this.roadSystem.hasRoad(coord) &&
          !this.isAdjacentToDestinationDriveway(coord)) {
        return coord;
      }
    }
    return null;
  }

  private findValid2x2SpawnLocation(): GridCoord | null {
    const maxAttempts = 100;
    for (let i = 0; i < maxAttempts; i++) {
      const x = Phaser.Math.Between(0, this.gridSystem['gridWidth'] - 2);  // Leave room for 2 cells
      const y = Phaser.Math.Between(0, this.gridSystem['gridHeight'] - 2);

      // Check all 4 cells
      let valid = true;
      for (let dx = 0; dx < 2 && valid; dx++) {
        for (let dy = 0; dy < 2 && valid; dy++) {
          const cell = { x: x + dx, y: y + dy };
          const key = this.gridSystem.coordToString(cell);

          if (this.occupiedCells.has(key) || this.roadSystem.hasRoad(cell)) {
            valid = false;
          }
        }
      }

      if (valid) {
        return { x, y };  // Return top-left anchor
      }
    }
    return null;
  }

  hasBuildingAt(coord: GridCoord): boolean {
    const key = this.gridSystem.coordToString(coord);
    return this.occupiedCells.has(key);
  }

  private isAdjacentToDestinationDriveway(housePosition: GridCoord): boolean {
    // Get all 8 adjacent cells around the proposed house position
    const adjacentCells = [
      { x: housePosition.x - 1, y: housePosition.y - 1 },  // NW
      { x: housePosition.x, y: housePosition.y - 1 },      // N
      { x: housePosition.x + 1, y: housePosition.y - 1 },  // NE
      { x: housePosition.x - 1, y: housePosition.y },      // W
      { x: housePosition.x + 1, y: housePosition.y },      // E
      { x: housePosition.x - 1, y: housePosition.y + 1 },  // SW
      { x: housePosition.x, y: housePosition.y + 1 },      // S
      { x: housePosition.x + 1, y: housePosition.y + 1 }   // SE
    ];

    // Check all destinations to see if any driveway cell matches an adjacent cell
    const allDestinations = this.getDestinations();

    for (const destination of allDestinations) {
      const drivewayCell = destination.drivewayEdge.cell;

      // Check if any adjacent cell is this destination's driveway
      for (const adj of adjacentCells) {
        if (adj.x === drivewayCell.x && adj.y === drivewayCell.y) {
          return true;  // House would be adjacent to a driveway
        }
      }
    }

    return false;  // Not adjacent to any driveway
  }

  /**
   * Checks if a driveway cell would be adjacent to any existing house.
   * This prevents destinations from spawning with driveways next to houses.
   * Mirrors isAdjacentToDestinationDriveway() logic.
   */
  private isDrivewayAdjacentToHouse(drivewayCell: GridCoord): boolean {
    // Get all 8 adjacent cells around the proposed driveway cell
    const adjacentCells = [
      { x: drivewayCell.x - 1, y: drivewayCell.y - 1 },  // NW
      { x: drivewayCell.x, y: drivewayCell.y - 1 },      // N
      { x: drivewayCell.x + 1, y: drivewayCell.y - 1 },  // NE
      { x: drivewayCell.x - 1, y: drivewayCell.y },      // W
      { x: drivewayCell.x + 1, y: drivewayCell.y },      // E
      { x: drivewayCell.x - 1, y: drivewayCell.y + 1 },  // SW
      { x: drivewayCell.x, y: drivewayCell.y + 1 },      // S
      { x: drivewayCell.x + 1, y: drivewayCell.y + 1 }   // SE
    ];

    // Get all existing houses
    const allHouses = this.getHouses();

    // Check if any house position matches an adjacent cell
    for (const house of allHouses) {
      for (const adj of adjacentCells) {
        if (adj.x === house.position.x && adj.y === house.position.y) {
          return true;  // Driveway would be adjacent to a house
        }
      }
    }

    return false;  // Not adjacent to any house
  }

  getHouses(): House[] {
    return Array.from(this.houses.values());
  }

  getDestinations(): Destination[] {
    return Array.from(this.destinations.values());
  }

  getHousesByColor(color: DestinationColor): House[] {
    return this.getHouses().filter(h => h.color === color);
  }

  getDestinationsByColor(color: DestinationColor): Destination[] {
    return this.getDestinations().filter(d => d.color === color);
  }

  public generateTrip(scene: Phaser.Scene): Trip | null {
    const destinations = Array.from(this.destinations.values());
    if (destinations.length === 0) return null;

    // Pick random destination
    const destination = destinations[Math.floor(Math.random() * destinations.length)];

    // Use driveway cell as pickup location (now pathfindable via road network)
    let pickupLocation = destination.drivewayEdge.cell;

    // Verify the driveway cell is actually registered as a road
    const isDrivewayRoad = this.roadSystem.hasRoad(pickupLocation);
    console.log(`Trip generation: Driveway cell (${pickupLocation.x},${pickupLocation.y}) is road? ${isDrivewayRoad}`);

    if (!isDrivewayRoad) {
      // This should NEVER happen after fixing destination creation
      console.error(`CRITICAL: Driveway at (${pickupLocation.x},${pickupLocation.y}) not registered as road!`);
      console.error(`This destination's driveway was not properly initialized.`);
      console.error(`Skipping trip generation for this destination.`);

      // Don't generate trip - the destination is broken
      return null;
    }

    // Create trip ID
    const id = `trip_${this.tripIdCounter++}`;

    // Create map pin sprite at destination center (visual stays at building)
    // For 2x2 destinations, center between all 4 cells
    const worldPos = this.gridSystem.gridToWorld(destination.position);
    const pinCenterX = worldPos.x + GRID_SIZE;        // Center X (between 2 cells)
    const pinCenterY = worldPos.y + GRID_SIZE - 6;    // Center Y (moved up 6px)

    // Create map pin shape (like Google Maps)
    const sprite = scene.add.graphics();
    this.drawTripPin(sprite, pinCenterX, pinCenterY, 0xffffff);  // White pin

    // Set depth higher than destinations (which are at 10)
    sprite.setDepth(15);

    // Store pickup location (driveway cell, not adjacent road)
    const trip = new Trip(
      id,
      destination.id,
      pickupLocation,  // Driveway cell is now pathfindable
      destination.color,
      sprite,
      pinCenterX,
      pinCenterY,
      scene.time.now  // Pass Phaser game time for trip age tracking
    );

    this.trips.set(id, trip);
    console.log(`Generated trip ${id} at ${destination.color} destination, pickup at (${pickupLocation.x}, ${pickupLocation.y})`);

    // Update trip counts for this destination
    this.updateTripCountsForDestination(destination.id, scene);

    return trip;
  }

  private updateTripCountsForDestination(destinationId: string, scene: Phaser.Scene): void {
    // Get all trips at this destination
    const tripsAtDestination = Array.from(this.trips.values()).filter(
      t => t.destinationId === destinationId && !t.assignedCarId
    );

    const tripCount = tripsAtDestination.length;

    // Update or create count text for each trip
    tripsAtDestination.forEach((trip, index) => {
      if (!trip.countText) {
        // Create count text to the bottom right of the pin
        const textX = trip.pinCenterX + 15; // 15px to the right
        const textY = trip.pinCenterY + 11;  // 11px down

        trip.countText = scene.add.text(textX, textY, '', {
          fontSize: '16px',
          color: '#ffffff',
          fontFamily: 'Arial',
          stroke: '#000000',
          strokeThickness: 2
        });
        trip.countText.setDepth(16); // Above trip markers
      }

      // Only show count if there are multiple trips
      if (tripCount > 1) {
        trip.countText.setText(`${tripCount}`);
        trip.countText.setVisible(true);
      } else {
        trip.countText.setVisible(false);
      }
    });
  }

  private randomDrivewayEdge(position: GridCoord): { cell: GridCoord; direction: 'north' | 'south' | 'east' | 'west' } {
    const allEdges = [
      // Top edges
      { cell: { x: position.x, y: position.y }, direction: 'north' as const },
      { cell: { x: position.x + 1, y: position.y }, direction: 'north' as const },
      // Right edges
      { cell: { x: position.x + 1, y: position.y }, direction: 'east' as const },
      { cell: { x: position.x + 1, y: position.y + 1 }, direction: 'east' as const },
      // Bottom edges
      { cell: { x: position.x, y: position.y + 1 }, direction: 'south' as const },
      { cell: { x: position.x + 1, y: position.y + 1 }, direction: 'south' as const },
      // Left edges
      { cell: { x: position.x, y: position.y }, direction: 'west' as const },
      { cell: { x: position.x, y: position.y + 1 }, direction: 'west' as const },
    ];

    // Filter to only valid edges (those that don't point off-grid AND not adjacent to houses)
    const validEdges = allEdges.filter(edge => {
      const adjacentCell = this.calculateAdjacentCell(edge.cell, edge.direction);

      // Check 1: Adjacent cell must be on-grid
      if (!this.gridSystem.isValidGridPosition(adjacentCell)) {
        return false;
      }

      // Check 2: Driveway cell must not be adjacent to any existing house
      if (this.isDrivewayAdjacentToHouse(edge.cell)) {
        return false;
      }

      return true;
    });

    // If no valid edges (all filtered out), return first as fallback
    if (validEdges.length === 0) {
      console.warn(`No valid driveway edges for position (${position.x}, ${position.y}) - all edges filtered due to adjacent houses or off-grid`);
      return allEdges[0];
    }

    return validEdges[Math.floor(Math.random() * validEdges.length)];
  }

  private calculateAdjacentCell(cell: GridCoord, direction: 'north' | 'south' | 'east' | 'west'): GridCoord {
    switch (direction) {
      case 'north':
        return { x: cell.x, y: cell.y - 1 };
      case 'south':
        return { x: cell.x, y: cell.y + 1 };
      case 'east':
        return { x: cell.x + 1, y: cell.y };
      case 'west':
        return { x: cell.x - 1, y: cell.y };
    }
  }

  private createBuildingWalls(
    worldPos: { x: number; y: number },
    width: number,
    height: number,
    wallThickness: number,
    drivewayEdge: { cell: GridCoord; direction: 'north' | 'south' | 'east' | 'west' },
    buildingPosition: GridCoord
  ): Phaser.GameObjects.Rectangle[] {
    const walls: Phaser.GameObjects.Rectangle[] = [];
    const centerX = worldPos.x + GRID_SIZE;
    const centerY = worldPos.y + GRID_SIZE;

    const { cell, direction } = drivewayEdge;

    // Calculate which edge has the driveway opening
    const relativeX = cell.x - buildingPosition.x;  // 0 or 1
    const relativeY = cell.y - buildingPosition.y;  // 0 or 1

    const wallColor = 0xffffff;  // White walls
    const openingSize = 40;  // Fixed integer for pixel-perfect alignment

    // North wall
    if (direction !== 'north' || relativeY !== 0) {
      walls.push(this.scene.add.rectangle(
        centerX,
        centerY - height / 2,
        width,
        wallThickness,
        wallColor
      ));
    } else {
      // North wall with opening - split into two segments
      const gapCenter = worldPos.x + (relativeX === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      const leftWidth = (gapCenter - worldPos.x - openingSize / 2);
      const rightWidth = (worldPos.x + width - gapCenter - openingSize / 2);

      if (leftWidth > 0) {
        walls.push(this.scene.add.rectangle(
          worldPos.x + leftWidth / 2,
          centerY - height / 2,
          leftWidth,
          wallThickness,
          wallColor
        ));
      }
      if (rightWidth > 0) {
        walls.push(this.scene.add.rectangle(
          worldPos.x + width - rightWidth / 2,
          centerY - height / 2,
          rightWidth,
          wallThickness,
          wallColor
        ));
      }
    }

    // South wall
    if (direction !== 'south' || relativeY !== 1) {
      walls.push(this.scene.add.rectangle(
        centerX,
        centerY + height / 2,
        width,
        wallThickness,
        wallColor
      ));
    } else {
      // South wall with opening - split into two segments
      const gapCenter = worldPos.x + (relativeX === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      const leftWidth = (gapCenter - worldPos.x - openingSize / 2);
      const rightWidth = (worldPos.x + width - gapCenter - openingSize / 2);

      if (leftWidth > 0) {
        walls.push(this.scene.add.rectangle(
          worldPos.x + leftWidth / 2,
          centerY + height / 2,
          leftWidth,
          wallThickness,
          wallColor
        ));
      }
      if (rightWidth > 0) {
        walls.push(this.scene.add.rectangle(
          worldPos.x + width - rightWidth / 2,
          centerY + height / 2,
          rightWidth,
          wallThickness,
          wallColor
        ));
      }
    }

    // West wall
    if (direction !== 'west' || relativeX !== 0) {
      walls.push(this.scene.add.rectangle(
        centerX - width / 2,
        centerY,
        wallThickness,
        height,
        wallColor
      ));
    } else {
      // West wall with opening - split into two segments
      const gapCenter = worldPos.y + (relativeY === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      const topHeight = (gapCenter - worldPos.y - openingSize / 2);
      const bottomHeight = (worldPos.y + height - gapCenter - openingSize / 2);

      if (topHeight > 0) {
        walls.push(this.scene.add.rectangle(
          centerX - width / 2,
          worldPos.y + topHeight / 2,
          wallThickness,
          topHeight,
          wallColor
        ));
      }
      if (bottomHeight > 0) {
        walls.push(this.scene.add.rectangle(
          centerX - width / 2,
          worldPos.y + height - bottomHeight / 2,
          wallThickness,
          bottomHeight,
          wallColor
        ));
      }
    }

    // East wall
    if (direction !== 'east' || relativeX !== 1) {
      walls.push(this.scene.add.rectangle(
        centerX + width / 2,
        centerY,
        wallThickness,
        height,
        wallColor
      ));
    } else {
      // East wall with opening - split into two segments
      const gapCenter = worldPos.y + (relativeY === 0 ? GRID_SIZE / 2 : GRID_SIZE * 1.5);
      const topHeight = (gapCenter - worldPos.y - openingSize / 2);
      const bottomHeight = (worldPos.y + height - gapCenter - openingSize / 2);

      if (topHeight > 0) {
        walls.push(this.scene.add.rectangle(
          centerX + width / 2,
          worldPos.y + topHeight / 2,
          wallThickness,
          topHeight,
          wallColor
        ));
      }
      if (bottomHeight > 0) {
        walls.push(this.scene.add.rectangle(
          centerX + width / 2,
          worldPos.y + height - bottomHeight / 2,
          wallThickness,
          bottomHeight,
          wallColor
        ));
      }
    }

    return walls;
  }

  private findRoadAtDriveway(destination: Destination): GridCoord | null {
    if (!destination.drivewayEdge) {
      return null;
    }

    const { cell, direction } = destination.drivewayEdge;

    // Calculate the cell adjacent to the driveway edge
    let adjacentCell: GridCoord;
    switch (direction) {
      case 'north':
        adjacentCell = { x: cell.x, y: cell.y - 1 };
        break;
      case 'south':
        adjacentCell = { x: cell.x, y: cell.y + 1 };
        break;
      case 'east':
        adjacentCell = { x: cell.x + 1, y: cell.y };
        break;
      case 'west':
        adjacentCell = { x: cell.x - 1, y: cell.y };
        break;
    }

    // Check if there's a road at the adjacent cell
    if (this.roadSystem.hasRoad(adjacentCell)) {
      return adjacentCell;
    }

    return null;
  }

  public getAvailableTrips(): Trip[] {
    return Array.from(this.trips.values()).filter(trip => !trip.assignedCarId);
  }

  public getTripsByColor(color: DestinationColor): Trip[] {
    return Array.from(this.trips.values())
      .filter(trip => trip.color === color && !trip.assignedCarId);
  }

  public removeTrip(tripId: string): void {
    const trip = this.trips.get(tripId);
    if (trip) {
      const destinationId = trip.destinationId;
      trip.destroy();
      this.trips.delete(tripId);
      // Update counts for remaining trips at this destination
      this.updateTripCountsForDestination(destinationId, this.scene);
    }
  }

  public assignTrip(tripId: string, carId: string): void {
    const trip = this.trips.get(tripId);
    if (trip) {
      const destinationId = trip.destinationId;
      trip.assignedCarId = carId;
      // Update counts for remaining unassigned trips at this destination
      this.updateTripCountsForDestination(destinationId, this.scene);
    }
  }

  public getTrip(tripId: string): Trip | undefined {
    return this.trips.get(tripId);
  }

  public getHousesMap(): Map<string, House> {
    return this.houses;
  }

  public getDestinationsMap(): Map<string, Destination> {
    return this.destinations;
  }

  public drawTripPin(
    graphics: Phaser.GameObjects.Graphics,
    centerX: number,
    centerY: number,
    color: number
  ): void {
    const pinSize = GRID_SIZE * 0.3;  // Pin radius
    const pinPointHeight = pinSize * 0.6;  // Height of the pointing triangle

    // Clear previous drawings
    graphics.clear();

    // Draw pin shadow (subtle, underneath)
    graphics.fillStyle(0x000000, 0.2);
    graphics.fillEllipse(centerX, centerY + pinSize + pinPointHeight, pinSize * 0.8, pinSize * 0.3);

    // Draw pin body (circle + triangle pointing down)
    graphics.fillStyle(color);  // Pin color
    graphics.lineStyle(0);  // No outline

    // Circle part (top of pin)
    graphics.fillCircle(centerX, centerY, pinSize);

    // Triangle pointing down
    const trianglePath = new Phaser.Geom.Triangle(
      centerX - pinSize * 0.5, centerY + pinSize * 0.5,  // Left point
      centerX + pinSize * 0.5, centerY + pinSize * 0.5,  // Right point
      centerX, centerY + pinSize + pinPointHeight  // Bottom point (tip)
    );
    graphics.fillTriangleShape(trianglePath);
  }

  private drawDiagonalDriveway(
    graphics: Phaser.GameObjects.Graphics,
    centerX: number,
    centerY: number,
    direction: Direction,
    buildingSize: number
  ): void {
    const halfDriveway = 16;
    const drivewayExtension = 8;  // Extend into building to eliminate gaps
    const shiftAmount = 8;  // Amount houses shift toward adjacent roads

    // Map direction to angle
    const angles: Record<string, number> = {
      [Direction.NE]: -Math.PI / 4,
      [Direction.NW]: -3 * Math.PI / 4,
      [Direction.SE]: Math.PI / 4,
      [Direction.SW]: 3 * Math.PI / 4
    };

    const angle = angles[direction];
    const perpAngle = angle + Math.PI / 2;

    // Calculate perpendicular offsets for driveway width
    const offsetX = Math.cos(perpAngle) * halfDriveway;
    const offsetY = Math.sin(perpAngle) * halfDriveway;

    // Calculate dynamic extension to reach diagonal road center from house center
    // Diagonal distance is sqrt(2) times the cardinal distance
    // Formula: (GRID_SIZE - shiftAmount) * sqrt(2) = distance from house center to road center
    // = (64 - 8) * 1.414 ≈ 79px
    const extendDist = (GRID_SIZE - shiftAmount) * Math.SQRT2;
    const extendX = Math.cos(angle) * extendDist;
    const extendY = Math.sin(angle) * extendDist;

    // Start driveway from house center (0 offset from center)
    const startX = centerX;
    const startY = centerY;

    // Draw polygon driveway - no border for clean appearance
    const roadGray = 0x6B7280;
    graphics.fillStyle(roadGray);

    graphics.beginPath();
    graphics.moveTo(startX - offsetX, startY - offsetY);
    graphics.lineTo(startX + offsetX, startY + offsetY);
    graphics.lineTo(startX + extendX + offsetX, startY + extendY + offsetY);
    graphics.lineTo(startX + extendX - offsetX, startY + extendY - offsetY);
    graphics.closePath();
    graphics.fillPath();
    // No stroke - removed for clean appearance
  }

  private drawTrees(
    graphics: Phaser.GameObjects.Graphics,
    centerX: number,
    centerY: number,
    buildingSize: number
  ): void {
    const treeRadius = 6;
    const treeOffset = buildingSize / 2 + 4;  // 24px from center

    // Top-left and top-right corners
    const trees = [
      { x: centerX - treeOffset, y: centerY - treeOffset },  // Top-left
      { x: centerX + treeOffset, y: centerY - treeOffset }   // Top-right
    ];

    for (const tree of trees) {
      // Draw trunk (small brown circle)
      graphics.fillStyle(0x654321);  // Brown
      graphics.fillCircle(tree.x, tree.y, 2);

      // Draw foliage (larger green circle)
      graphics.fillStyle(0x2D5016);  // Dark green
      graphics.fillCircle(tree.x, tree.y - 3, treeRadius);
    }
  }

  // Generic helper for finding road at driveway (works for any building type)
  private findRoadAtDrivewayGeneric(drivewayEdge: { cell: GridCoord; direction: string }): GridCoord | null {
    const { cell, direction } = drivewayEdge;
    let adjacentCell: GridCoord;

    switch (direction) {
      case 'north': adjacentCell = { x: cell.x, y: cell.y - 1 }; break;
      case 'south': adjacentCell = { x: cell.x, y: cell.y + 1 }; break;
      case 'east': adjacentCell = { x: cell.x + 1, y: cell.y }; break;
      case 'west': adjacentCell = { x: cell.x - 1, y: cell.y }; break;
      default: return null;
    }

    return this.roadSystem.hasRoad(adjacentCell) ? adjacentCell : null;
  }

  public getRoadCrews(): RoadCrew[] {
    return Array.from(this.roadCrews.values());
  }

  public getRoadCrewsMap(): Map<string, RoadCrew> {
    return this.roadCrews;
  }
}
