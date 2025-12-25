import { GridCoord, WorldCoord, Direction } from '../types';
import { GRID_SIZE, GRID_WIDTH, GRID_HEIGHT } from '../config/Constants';

export class GridSystem {
  private gridSize: number;
  private gridWidth: number;
  private gridHeight: number;

  constructor() {
    this.gridSize = GRID_SIZE;
    this.gridWidth = GRID_WIDTH;
    this.gridHeight = GRID_HEIGHT;
  }

  worldToGrid(world: WorldCoord): GridCoord {
    return {
      x: Math.floor(world.x / this.gridSize),
      y: Math.floor(world.y / this.gridSize)
    };
  }

  gridToWorld(grid: GridCoord): WorldCoord {
    return {
      x: grid.x * this.gridSize,
      y: grid.y * this.gridSize
    };
  }

  isValidGridPosition(coord: GridCoord): boolean {
    return (
      coord.x >= 0 &&
      coord.x < this.gridWidth &&
      coord.y >= 0 &&
      coord.y < this.gridHeight
    );
  }

  getNeighboringCells(coord: GridCoord): GridCoord[] {
    const neighbors: GridCoord[] = [
      { x: coord.x + 1, y: coord.y },
      { x: coord.x - 1, y: coord.y },
      { x: coord.x, y: coord.y + 1 },
      { x: coord.x, y: coord.y - 1 }
    ];

    return neighbors.filter(n => this.isValidGridPosition(n));
  }

  coordToString(coord: GridCoord): string {
    return `${coord.x},${coord.y}`;
  }

  stringToCoord(str: string): GridCoord {
    const [x, y] = str.split(',').map(Number);
    return { x, y };
  }

  calculateDirection(from: GridCoord, to: GridCoord): Direction {
    const dx = to.x - from.x;
    const dy = to.y - from.y;

    // Diagonal directions (adjacent diagonals)
    if (dx === 1 && dy === -1) return Direction.NE;
    if (dx === -1 && dy === -1) return Direction.NW;
    if (dx === 1 && dy === 1) return Direction.SE;
    if (dx === -1 && dy === 1) return Direction.SW;

    // Cardinal directions
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx > 0 ? Direction.EAST : Direction.WEST;
    } else if (Math.abs(dy) > Math.abs(dx)) {
      return dy > 0 ? Direction.SOUTH : Direction.NORTH;
    }
    return Direction.NONE;
  }

  areOppositeDirections(dir1: Direction, dir2: Direction): boolean {
    return (
      (dir1 === Direction.NORTH && dir2 === Direction.SOUTH) ||
      (dir1 === Direction.SOUTH && dir2 === Direction.NORTH) ||
      (dir1 === Direction.EAST && dir2 === Direction.WEST) ||
      (dir1 === Direction.WEST && dir2 === Direction.EAST) ||
      (dir1 === Direction.NE && dir2 === Direction.SW) ||
      (dir1 === Direction.SW && dir2 === Direction.NE) ||
      (dir1 === Direction.NW && dir2 === Direction.SE) ||
      (dir1 === Direction.SE && dir2 === Direction.NW)
    );
  }

  getRightSideOffset(direction: Direction): { x: number; y: number } {
    const LANE_OFFSET = 0.25; // 25% from center

    switch (direction) {
      case Direction.NORTH: return { x: LANE_OFFSET, y: 0 };  // Right side
      case Direction.SOUTH: return { x: -LANE_OFFSET, y: 0 };
      case Direction.EAST: return { x: 0, y: LANE_OFFSET };
      case Direction.WEST: return { x: 0, y: -LANE_OFFSET };
      case Direction.NONE: return { x: 0, y: 0 };
    }
  }
}
