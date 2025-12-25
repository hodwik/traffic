import Phaser from 'phaser';
import { GridCoord, Direction, IntersectionInfo } from '../types';
import { GRID_SIZE } from '../config/Constants';
import { darkenColor } from './ColorUtils';
import type { RoadSystem } from '../systems/RoadSystem';
import type { GridSystem } from '../systems/GridSystem';

export class RoadRenderer {
  private static readonly ROAD_WIDTH = 48;  // Fixed 48px (was GRID_SIZE * 0.8)
  private static readonly EXTENSION_LENGTH = GRID_SIZE * 0.5;
  private static readonly CORNER_RADIUS = 24;  // Fixed 24px (was GRID_SIZE * 0.2)
  private static readonly EDGE_OFFSET = GRID_SIZE * 0.375;

  private static readonly BORDER_WIDTH = 4;  // NEW: Bold border
  private static readonly BORDER_COLOR = darkenColor(0x6B7280, 0.4);  // Darker version of road gray
  private static readonly CENTER_LINE_COLOR = 0xFBBF24;  // Updated: Brighter yellow (was 0xFFDD00)
  private static readonly EDGE_LINE_COLOR = 0xFFFFFF;
  private static readonly CENTER_LINE_WIDTH = 2;
  private static readonly EDGE_LINE_WIDTH = 1.5;
  private static readonly DASH_LENGTH = 8;
  private static readonly DASH_GAP = 8;

  static detectIntersectionType(
    coord: GridCoord,
    roadSystem: RoadSystem,
    gridSystem: GridSystem
  ): IntersectionInfo {
    const neighbors = roadSystem.getNeighbors(coord);
    const connections: Direction[] = [];

    for (const neighbor of neighbors) {
      const dir = gridSystem.calculateDirection(coord, neighbor);
      connections.push(dir);
    }

    if (connections.length === 1) {
      return { type: 'dead-end', connections };
    }

    if (connections.length === 2) {
      const [dir1, dir2] = connections;
      const areOpposite = gridSystem.areOppositeDirections(dir1, dir2);
      return {
        type: areOpposite ? 'straight' : 'corner',
        connections
      };
    }

    if (connections.length === 3) {
      return { type: 't-junction', connections };
    }

    return { type: 'crossroad', connections };
  }

  static renderRoad(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    intersectionInfo: IntersectionInfo,
    fillColor: number
  ): void {
    graphics.clear();

    const connectionCount = intersectionInfo.connections.length;

    // Route to specialized method based on road type
    if (connectionCount === 0) {
      this.drawSingle(graphics, worldPos, fillColor);
    } else if (connectionCount === 1) {
      this.drawDeadEnd(graphics, worldPos, intersectionInfo.connections[0], fillColor);
    } else if (connectionCount === 2) {
      const [dir1, dir2] = intersectionInfo.connections;
      const areOpposite = this.areOppositeDirections(dir1, dir2);

      if (areOpposite) {
        // Straight road - determine if vertical, horizontal, or diagonal
        if (dir1 === Direction.NORTH || dir1 === Direction.SOUTH) {
          this.drawStraightVertical(graphics, worldPos, fillColor);
        } else if (dir1 === Direction.EAST || dir1 === Direction.WEST) {
          this.drawStraightHorizontal(graphics, worldPos, fillColor);
        } else if ((dir1 === Direction.NE && dir2 === Direction.SW) ||
                   (dir1 === Direction.SW && dir2 === Direction.NE)) {
          this.drawDiagonalNESW(graphics, worldPos, fillColor);
        } else if ((dir1 === Direction.NW && dir2 === Direction.SE) ||
                   (dir1 === Direction.SE && dir2 === Direction.NW)) {
          this.drawDiagonalNWSE(graphics, worldPos, fillColor);
        }
      } else {
        // Check if perpendicular (corner) or not (intersection)
        if (this.arePerpendicular(dir1, dir2)) {
          this.drawCornerCurve(graphics, worldPos, intersectionInfo.connections, fillColor);
        } else {
          // Non-perpendicular 2-connection = intersection
          this.drawIntersection(graphics, worldPos, intersectionInfo, fillColor);
        }
      }
    } else {
      // T-junction or crossroad (3+ connections)
      this.drawIntersection(graphics, worldPos, intersectionInfo, fillColor);
    }

    // Draw lane markings on top
    this.drawLaneMarkings(graphics, worldPos, intersectionInfo);
  }

  private static drawSingle(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    color: number
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const hw = this.ROAD_WIDTH / 2;

    // Draw border circle using stroke (revamp approach)
    graphics.lineStyle(this.BORDER_WIDTH, color);
    graphics.beginPath();
    graphics.arc(cellCenter.x, cellCenter.y, hw + this.BORDER_WIDTH / 2, 0, Math.PI * 2);
    graphics.closePath();
    graphics.strokePath();

    // Draw road circle
    graphics.fillStyle(color);
    graphics.beginPath();
    graphics.arc(cellCenter.x, cellCenter.y, hw, 0, Math.PI * 2);
    graphics.closePath();
    graphics.fillPath();
  }

  private static drawDeadEnd(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    direction: Direction,
    color: number
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const hw = this.ROAD_WIDTH / 2;

    // Check if diagonal direction
    const diagonalDirections = [Direction.NE, Direction.NW, Direction.SE, Direction.SW];
    const isDiagonal = diagonalDirections.includes(direction);

    if (isDiagonal) {
      // Draw diagonal dead end
      this.drawDiagonalDeadEnd(graphics, cellCenter, direction, color, hw);
      return;
    }

    // Draw extension from center to edge
    const extensionLength = GRID_SIZE / 2;  // Half cell to reach edge

    if (direction === Direction.NORTH || direction === Direction.SOUTH) {
      const startY = direction === Direction.SOUTH
        ? cellCenter.y
        : cellCenter.y - extensionLength;

      // Draw border (filled rect)
      graphics.fillStyle(this.BORDER_COLOR);
      graphics.fillRect(
        cellCenter.x - hw - this.BORDER_WIDTH,
        startY,
        this.ROAD_WIDTH + this.BORDER_WIDTH * 2,
        extensionLength
      );

      // Draw road (filled rect)
      graphics.fillStyle(color);
      graphics.fillRect(
        cellCenter.x - hw,
        startY,
        this.ROAD_WIDTH,
        extensionLength
      );
    } else {
      const startX = direction === Direction.EAST
        ? cellCenter.x
        : cellCenter.x - extensionLength;

      // Draw border (filled rect)
      graphics.fillStyle(this.BORDER_COLOR);
      graphics.fillRect(
        startX,
        cellCenter.y - hw - this.BORDER_WIDTH,
        extensionLength,
        this.ROAD_WIDTH + this.BORDER_WIDTH * 2
      );

      // Draw road (filled rect)
      graphics.fillStyle(color);
      graphics.fillRect(
        startX,
        cellCenter.y - hw,
        extensionLength,
        this.ROAD_WIDTH
      );
    }

    // Draw rounded cap at center (border)
    graphics.fillStyle(color);
    graphics.fillCircle(cellCenter.x, cellCenter.y, hw + this.BORDER_WIDTH);

    // Draw rounded cap at center (road)
    graphics.fillStyle(color);
    graphics.fillCircle(cellCenter.x, cellCenter.y, hw);

    // Draw dashed center line on extension
    this.drawDashedCenterLine(graphics, cellCenter, direction);
  }

  private static drawDiagonalDeadEnd(
    graphics: Phaser.GameObjects.Graphics,
    center: { x: number; y: number },
    direction: Direction,
    color: number,
    hw: number
  ): void {
    // Map direction to angle
    const angles: Record<string, number> = {
      [Direction.NE]: -Math.PI / 4,
      [Direction.NW]: -3 * Math.PI / 4,
      [Direction.SE]: Math.PI / 4,
      [Direction.SW]: 3 * Math.PI / 4
    };

    const angle = angles[direction];
    const perpAngle = angle + Math.PI / 2;

    // Calculate offsets
    const offsetX = Math.cos(perpAngle) * hw;
    const offsetY = Math.sin(perpAngle) * hw;

    const borderOffsetX = Math.cos(perpAngle) * (hw + this.BORDER_WIDTH);
    const borderOffsetY = Math.sin(perpAngle) * (hw + this.BORDER_WIDTH);

    const extendDist = GRID_SIZE / 2;
    const dx = Math.cos(angle) * extendDist;
    const dy = Math.sin(angle) * extendDist;

    const endX = center.x + dx;
    const endY = center.y + dy;

    // Draw border (filled polygon)
    graphics.fillStyle(this.BORDER_COLOR);
    graphics.beginPath();
    graphics.moveTo(center.x + borderOffsetX, center.y + borderOffsetY);
    graphics.lineTo(center.x - borderOffsetX, center.y - borderOffsetY);
    graphics.lineTo(endX - borderOffsetX, endY - borderOffsetY);
    graphics.lineTo(endX + borderOffsetX, endY + borderOffsetY);
    graphics.closePath();
    graphics.fillPath();

    // Draw road (filled polygon)
    graphics.fillStyle(color);
    graphics.beginPath();
    graphics.moveTo(center.x + offsetX, center.y + offsetY);
    graphics.lineTo(center.x - offsetX, center.y - offsetY);
    graphics.lineTo(endX - offsetX, endY - offsetY);
    graphics.lineTo(endX + offsetX, endY + offsetY);
    graphics.closePath();
    graphics.fillPath();

    // Draw rounded cap at center (border)
    graphics.fillStyle(this.BORDER_COLOR);
    graphics.fillCircle(center.x, center.y, hw + this.BORDER_WIDTH);

    // Draw rounded cap at center (road)
    graphics.fillStyle(color);
    graphics.fillCircle(center.x, center.y, hw);
  }

  private static drawStraightVertical(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    color: number
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const hw = this.ROAD_WIDTH / 2;

    // Draw border (filled rect)
    graphics.fillStyle(this.BORDER_COLOR);
    graphics.fillRect(
      cellCenter.x - hw - this.BORDER_WIDTH,
      cellCenter.y - GRID_SIZE / 2,
      this.ROAD_WIDTH + this.BORDER_WIDTH * 2,
      GRID_SIZE
    );

    // Draw road (filled rect)
    graphics.fillStyle(color);
    graphics.fillRect(
      cellCenter.x - hw,
      cellCenter.y - GRID_SIZE / 2,
      this.ROAD_WIDTH,
      GRID_SIZE
    );

    // Draw dashed yellow center line
    graphics.lineStyle(this.CENTER_LINE_WIDTH, this.CENTER_LINE_COLOR);

    for (let dist = 0; dist < GRID_SIZE; dist += this.DASH_LENGTH + this.DASH_GAP) {
      const startY = cellCenter.y - GRID_SIZE / 2 + dist;
      const endY = Math.min(startY + this.DASH_LENGTH, cellCenter.y + GRID_SIZE / 2);

      graphics.beginPath();
      graphics.moveTo(cellCenter.x, startY);
      graphics.lineTo(cellCenter.x, endY);
      graphics.strokePath();
    }
  }

  private static drawStraightHorizontal(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    color: number
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const hw = this.ROAD_WIDTH / 2;

    // Draw border (filled rect)
    graphics.fillStyle(this.BORDER_COLOR);
    graphics.fillRect(
      cellCenter.x - GRID_SIZE / 2,
      cellCenter.y - hw - this.BORDER_WIDTH,
      GRID_SIZE,
      this.ROAD_WIDTH + this.BORDER_WIDTH * 2
    );

    // Draw road (filled rect)
    graphics.fillStyle(color);
    graphics.fillRect(
      cellCenter.x - GRID_SIZE / 2,
      cellCenter.y - hw,
      GRID_SIZE,
      this.ROAD_WIDTH
    );

    // Draw dashed yellow center line
    graphics.lineStyle(this.CENTER_LINE_WIDTH, this.CENTER_LINE_COLOR);

    for (let dist = 0; dist < GRID_SIZE; dist += this.DASH_LENGTH + this.DASH_GAP) {
      const startX = cellCenter.x - GRID_SIZE / 2 + dist;
      const endX = Math.min(startX + this.DASH_LENGTH, cellCenter.x + GRID_SIZE / 2);

      graphics.beginPath();
      graphics.moveTo(startX, cellCenter.y);
      graphics.lineTo(endX, cellCenter.y);
      graphics.strokePath();
    }
  }

  private static drawDiagonalNESW(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    color: number
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const hw = this.ROAD_WIDTH / 2;
    const cs = GRID_SIZE;

    // Angle: -45° (NE to SW)
    const angle = -Math.PI / 4;
    const perpAngle = angle + Math.PI / 2;

    // Calculate perpendicular offsets for road width
    const offsetX = Math.cos(perpAngle) * hw;
    const offsetY = Math.sin(perpAngle) * hw;

    const borderOffsetX = Math.cos(perpAngle) * (hw + this.BORDER_WIDTH);
    const borderOffsetY = Math.sin(perpAngle) * (hw + this.BORDER_WIDTH);

    // Draw border (filled polygon)
    graphics.fillStyle(this.BORDER_COLOR);
    graphics.beginPath();
    graphics.moveTo(cellCenter.x - cs / 2 + borderOffsetX, cellCenter.y + cs / 2 + borderOffsetY);
    graphics.lineTo(cellCenter.x - cs / 2 - borderOffsetX, cellCenter.y + cs / 2 - borderOffsetY);
    graphics.lineTo(cellCenter.x + cs / 2 - borderOffsetX, cellCenter.y - cs / 2 - borderOffsetY);
    graphics.lineTo(cellCenter.x + cs / 2 + borderOffsetX, cellCenter.y - cs / 2 + borderOffsetY);
    graphics.closePath();
    graphics.fillPath();

    // Draw road (filled polygon)
    graphics.fillStyle(color);
    graphics.beginPath();
    graphics.moveTo(cellCenter.x - cs / 2 + offsetX, cellCenter.y + cs / 2 + offsetY);
    graphics.lineTo(cellCenter.x - cs / 2 - offsetX, cellCenter.y + cs / 2 - offsetY);
    graphics.lineTo(cellCenter.x + cs / 2 - offsetX, cellCenter.y - cs / 2 - offsetY);
    graphics.lineTo(cellCenter.x + cs / 2 + offsetX, cellCenter.y - cs / 2 + offsetY);
    graphics.closePath();
    graphics.fillPath();
  }

  private static drawDiagonalNWSE(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    color: number
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const hw = this.ROAD_WIDTH / 2;
    const cs = GRID_SIZE;

    // Angle: 45° (NW to SE)
    const angle = Math.PI / 4;
    const perpAngle = angle + Math.PI / 2;

    // Calculate perpendicular offsets for road width
    const offsetX = Math.cos(perpAngle) * hw;
    const offsetY = Math.sin(perpAngle) * hw;

    const borderOffsetX = Math.cos(perpAngle) * (hw + this.BORDER_WIDTH);
    const borderOffsetY = Math.sin(perpAngle) * (hw + this.BORDER_WIDTH);

    // Draw border (filled polygon)
    graphics.fillStyle(this.BORDER_COLOR);
    graphics.beginPath();
    graphics.moveTo(cellCenter.x - cs / 2 - borderOffsetX, cellCenter.y - cs / 2 + borderOffsetY);
    graphics.lineTo(cellCenter.x - cs / 2 + borderOffsetX, cellCenter.y - cs / 2 - borderOffsetY);
    graphics.lineTo(cellCenter.x + cs / 2 + borderOffsetX, cellCenter.y + cs / 2 - borderOffsetY);
    graphics.lineTo(cellCenter.x + cs / 2 - borderOffsetX, cellCenter.y + cs / 2 + borderOffsetY);
    graphics.closePath();
    graphics.fillPath();

    // Draw road (filled polygon)
    graphics.fillStyle(color);
    graphics.beginPath();
    graphics.moveTo(cellCenter.x - cs / 2 - offsetX, cellCenter.y - cs / 2 + offsetY);
    graphics.lineTo(cellCenter.x - cs / 2 + offsetX, cellCenter.y - cs / 2 - offsetY);
    graphics.lineTo(cellCenter.x + cs / 2 + offsetX, cellCenter.y + cs / 2 - offsetY);
    graphics.lineTo(cellCenter.x + cs / 2 - offsetX, cellCenter.y + cs / 2 + offsetY);
    graphics.closePath();
    graphics.fillPath();
  }

  private static drawIntersection(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    info: IntersectionInfo,
    color: number
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const hw = this.ROAD_WIDTH / 2;

    // Draw center circle to fill middle
    graphics.lineStyle(this.BORDER_WIDTH, color);
    graphics.fillStyle(color);

    graphics.beginPath();
    graphics.arc(cellCenter.x, cellCenter.y, hw + 2, 0, Math.PI * 2);
    graphics.closePath();
    graphics.fillPath();
    graphics.strokePath();

    // Draw each arm extending from center
    for (const dir of info.connections) {
      this.drawIntersectionArm(graphics, worldPos, dir, color);
    }
  }

  private static drawIntersectionArm(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    direction: Direction,
    color: number
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const hw = this.ROAD_WIDTH / 2;
    const extensionLength = GRID_SIZE / 2;  // Half cell to edge

    // Check if diagonal direction
    const diagonalDirections = [Direction.NE, Direction.NW, Direction.SE, Direction.SW];
    if (diagonalDirections.includes(direction)) {
      // Draw diagonal arm
      const angles: Record<string, number> = {
        [Direction.NE]: -Math.PI / 4,
        [Direction.NW]: -3 * Math.PI / 4,
        [Direction.SE]: Math.PI / 4,
        [Direction.SW]: 3 * Math.PI / 4
      };

      const angle = angles[direction];
      const perpAngle = angle + Math.PI / 2;

      const offsetX = Math.cos(perpAngle) * hw;
      const offsetY = Math.sin(perpAngle) * hw;

      const borderOffsetX = Math.cos(perpAngle) * (hw + this.BORDER_WIDTH);
      const borderOffsetY = Math.sin(perpAngle) * (hw + this.BORDER_WIDTH);

      const dx = Math.cos(angle) * extensionLength;
      const dy = Math.sin(angle) * extensionLength;

      const endX = cellCenter.x + dx;
      const endY = cellCenter.y + dy;

      // Draw border (filled polygon)
      graphics.fillStyle(this.BORDER_COLOR);
      graphics.beginPath();
      graphics.moveTo(cellCenter.x + borderOffsetX, cellCenter.y + borderOffsetY);
      graphics.lineTo(cellCenter.x - borderOffsetX, cellCenter.y - borderOffsetY);
      graphics.lineTo(endX - borderOffsetX, endY - borderOffsetY);
      graphics.lineTo(endX + borderOffsetX, endY + borderOffsetY);
      graphics.closePath();
      graphics.fillPath();

      // Draw road (filled polygon)
      graphics.fillStyle(color);
      graphics.beginPath();
      graphics.moveTo(cellCenter.x + offsetX, cellCenter.y + offsetY);
      graphics.lineTo(cellCenter.x - offsetX, cellCenter.y - offsetY);
      graphics.lineTo(endX - offsetX, endY - offsetY);
      graphics.lineTo(endX + offsetX, endY + offsetY);
      graphics.closePath();
      graphics.fillPath();
    } else {
      // Draw cardinal arm with fill-based borders
      if (direction === Direction.NORTH || direction === Direction.SOUTH) {
        const startY = direction === Direction.SOUTH
          ? cellCenter.y
          : cellCenter.y - extensionLength;

        // Draw border (filled rect)
        graphics.fillStyle(this.BORDER_COLOR);
        graphics.fillRect(
          cellCenter.x - hw - this.BORDER_WIDTH,
          startY,
          this.ROAD_WIDTH + this.BORDER_WIDTH * 2,
          extensionLength
        );

        // Draw road (filled rect)
        graphics.fillStyle(color);
        graphics.fillRect(
          cellCenter.x - hw,
          startY,
          this.ROAD_WIDTH,
          extensionLength
        );
      } else {
        const startX = direction === Direction.EAST
          ? cellCenter.x
          : cellCenter.x - extensionLength;

        // Draw border (filled rect)
        graphics.fillStyle(this.BORDER_COLOR);
        graphics.fillRect(
          startX,
          cellCenter.y - hw - this.BORDER_WIDTH,
          extensionLength,
          this.ROAD_WIDTH + this.BORDER_WIDTH * 2
        );

        // Draw road (filled rect)
        graphics.fillStyle(color);
        graphics.fillRect(
          startX,
          cellCenter.y - hw,
          extensionLength,
          this.ROAD_WIDTH
        );
      }
    }
  }

  private static drawRoadSurface(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    info: IntersectionInfo,
    color: number
  ): void {
    // Draw dark border first
    graphics.lineStyle(this.BORDER_WIDTH, this.BORDER_COLOR);

    // Then fill with traffic color
    graphics.fillStyle(color);

    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    const rectX = cellCenter.x - this.ROAD_WIDTH / 2;
    const rectY = cellCenter.y - this.ROAD_WIDTH / 2;

    graphics.fillRect(rectX, rectY, this.ROAD_WIDTH, this.ROAD_WIDTH);
    graphics.strokeRect(rectX, rectY, this.ROAD_WIDTH, this.ROAD_WIDTH);

    for (const dir of info.connections) {
      this.drawExtension(graphics, cellCenter, dir, color);
    }

    if (info.type === 'corner') {
      this.drawCornerCurve(graphics, cellCenter, info.connections, color);
    } else if (info.type === 't-junction' || info.type === 'crossroad') {
      this.drawIntersectionCorners(graphics, cellCenter, info.connections, color);
    } else if (info.type === 'dead-end') {
      this.drawDeadEndCap(graphics, cellCenter, info.connections[0], color);
    }
  }

  private static drawExtension(
    graphics: Phaser.GameObjects.Graphics,
    center: { x: number; y: number },
    direction: Direction,
    color: number
  ): void {
    if (direction === Direction.NORTH || direction === Direction.SOUTH) {
      const x = center.x - this.ROAD_WIDTH / 2;
      const y = direction === Direction.NORTH
        ? center.y - this.EXTENSION_LENGTH
        : center.y;
      graphics.fillRect(x, y, this.ROAD_WIDTH, this.EXTENSION_LENGTH);
      graphics.strokeRect(x, y, this.ROAD_WIDTH, this.EXTENSION_LENGTH);
    } else {
      const x = direction === Direction.WEST
        ? center.x - this.EXTENSION_LENGTH
        : center.x;
      const y = center.y - this.ROAD_WIDTH / 2;
      graphics.fillRect(x, y, this.EXTENSION_LENGTH, this.ROAD_WIDTH);
      graphics.strokeRect(x, y, this.EXTENSION_LENGTH, this.ROAD_WIDTH);
    }
  }

  private static drawCornerCurve(
    graphics: Phaser.GameObjects.Graphics,
    center: { x: number; y: number },
    connections: Direction[],
    color: number
  ): void {
    // Convert worldPos (top-left) to cell center - matches all other draw methods
    const cellCenter = {
      x: center.x + GRID_SIZE / 2,
      y: center.y + GRID_SIZE / 2
    };

    // Port from revamp: Quarter-circle arc positioned at cell corner
    const [dir1, dir2] = connections;
    const hw = this.ROAD_WIDTH / 2;
    const cs = GRID_SIZE;

    // Calculate radius from revamp formula: roadWidth + hw/3 + 2 (~58px)
    const radius = this.ROAD_WIDTH + hw / 3 + 2;
    const innerRadius = 5;  // Small radius for inner corner curve

    // Abbreviate Direction enum values to match revamp logic
    const abbrev = (dir: Direction): string => {
      switch (dir) {
        case Direction.NORTH: return 'N';
        case Direction.EAST: return 'E';
        case Direction.SOUTH: return 'S';
        case Direction.WEST: return 'W';
        default: return dir;
      }
    };

    // Determine corner position and angles based on directions
    const sorted = [abbrev(dir1), abbrev(dir2)].sort().join('_');
    let startAngle: number, endAngle: number, cornerX: number, cornerY: number;

    if (sorted === 'E_N') {
      // Top-right corner
      cornerX = cellCenter.x + cs / 2;
      cornerY = cellCenter.y - cs / 2;
      startAngle = Math.PI / 2;
      endAngle = Math.PI;
    } else if (sorted === 'N_W') {
      // Top-left corner
      cornerX = cellCenter.x - cs / 2;
      cornerY = cellCenter.y - cs / 2;
      startAngle = 0;
      endAngle = Math.PI / 2;
    } else if (sorted === 'S_W') {
      // Bottom-left corner
      cornerX = cellCenter.x - cs / 2;
      cornerY = cellCenter.y + cs / 2;
      startAngle = -Math.PI / 2;
      endAngle = 0;
    } else if (sorted === 'E_S') {
      // Bottom-right corner
      cornerX = cellCenter.x + cs / 2;
      cornerY = cellCenter.y + cs / 2;
      startAngle = Math.PI;
      endAngle = Math.PI * 1.5;
    } else {
      // Fallback to old behavior for non-cardinal corners
      const offset1 = this.getDirectionOffset(dir1);
      const offset2 = this.getDirectionOffset(dir2);
      cornerX = cellCenter.x + (offset1.x + offset2.x) * (this.ROAD_WIDTH / 2);
      cornerY = cellCenter.y + (offset1.y + offset2.y) * (this.ROAD_WIDTH / 2);
      graphics.beginPath();
      graphics.arc(
        cornerX,
        cornerY,
        this.CORNER_RADIUS,
        this.getAngleForDirection(dir1),
        this.getAngleForDirection(dir2),
        false
      );
      graphics.lineTo(cornerX, cornerY);
      graphics.closePath();
      graphics.fillPath();
      return;
    }

    // Draw filled quarter-circle with rounded inner corner
    graphics.beginPath();
    graphics.arc(cornerX, cornerY, radius, startAngle, endAngle);
    graphics.arc(cornerX, cornerY, innerRadius, endAngle, startAngle, true);
    graphics.closePath();
    graphics.fillPath();

    // Draw border on both curved edges
    graphics.lineStyle(this.BORDER_WIDTH, this.BORDER_COLOR);
    graphics.beginPath();
    graphics.arc(cornerX, cornerY, radius, startAngle, endAngle);
    graphics.strokePath();
    graphics.beginPath();
    graphics.arc(cornerX, cornerY, innerRadius, startAngle, endAngle);
    graphics.strokePath();

    // Draw dashed yellow line following the curve
    this.drawCornerDashedLine(graphics, cornerX, cornerY, radius, hw, startAngle, endAngle);
  }

  private static drawCornerDashedLine(
    graphics: Phaser.GameObjects.Graphics,
    cornerX: number,
    cornerY: number,
    radius: number,
    hw: number,
    startAngle: number,
    endAngle: number
  ): void {
    // Draw dashed quarter-circle yellow line
    const dashedRadius = hw + 7;  // Offset from center to avoid inner corner

    graphics.lineStyle(2, this.CENTER_LINE_COLOR);

    const arcLength = Math.abs(endAngle - startAngle) * dashedRadius;
    const dashCount = Math.floor(arcLength / (this.DASH_LENGTH + this.DASH_GAP));
    const angleStep = (endAngle - startAngle) / dashCount;
    const dashAngle = angleStep * (this.DASH_LENGTH / (this.DASH_LENGTH + this.DASH_GAP));

    for (let i = 0; i < dashCount; i++) {
      const angle1 = startAngle + angleStep * i;
      const angle2 = angle1 + dashAngle;

      graphics.beginPath();
      graphics.arc(cornerX, cornerY, dashedRadius, angle1, angle2);
      graphics.strokePath();
    }
  }

  private static drawIntersectionCorners(
    graphics: Phaser.GameObjects.Graphics,
    center: { x: number; y: number },
    connections: Direction[],
    color: number
  ): void {
    const allDirs = [Direction.NORTH, Direction.EAST, Direction.SOUTH, Direction.WEST];

    for (let i = 0; i < allDirs.length; i++) {
      const dir1 = allDirs[i];
      const dir2 = allDirs[(i + 1) % 4];

      if (!connections.includes(dir1) && !connections.includes(dir2)) {
        this.drawOuterCornerRounding(graphics, center, dir1, dir2, color);
      }
    }
  }

  private static drawOuterCornerRounding(
    graphics: Phaser.GameObjects.Graphics,
    center: { x: number; y: number },
    dir1: Direction,
    dir2: Direction,
    color: number
  ): void {
    const offset1 = this.getDirectionOffset(dir1);
    const offset2 = this.getDirectionOffset(dir2);

    const cornerX = center.x + offset1.x * (this.ROAD_WIDTH / 2) + offset2.x * (this.ROAD_WIDTH / 2);
    const cornerY = center.y + offset1.y * (this.ROAD_WIDTH / 2) + offset2.y * (this.ROAD_WIDTH / 2);

    graphics.beginPath();
    graphics.arc(
      cornerX,
      cornerY,
      this.CORNER_RADIUS * 0.5,
      this.getAngleForDirection(dir1) + Math.PI,
      this.getAngleForDirection(dir2) + Math.PI,
      false
    );
    graphics.fillPath();
  }

  private static drawDeadEndCap(
    graphics: Phaser.GameObjects.Graphics,
    center: { x: number; y: number },
    direction: Direction,
    color: number
  ): void {
    const offset = this.getDirectionOffset(direction);
    const capCenter = {
      x: center.x + offset.x * this.EXTENSION_LENGTH,
      y: center.y + offset.y * this.EXTENSION_LENGTH
    };

    graphics.beginPath();
    graphics.arc(
      capCenter.x,
      capCenter.y,
      this.ROAD_WIDTH / 2,
      this.getAngleForDirection(direction),
      this.getAngleForDirection(direction) + Math.PI,
      false
    );
    graphics.fillPath();
  }

  private static drawLaneMarkings(
    graphics: Phaser.GameObjects.Graphics,
    worldPos: { x: number; y: number },
    info: IntersectionInfo
  ): void {
    const cellCenter = {
      x: worldPos.x + GRID_SIZE / 2,
      y: worldPos.y + GRID_SIZE / 2
    };

    if (info.type === 'straight' || info.type === 'dead-end') {
      graphics.lineStyle(this.CENTER_LINE_WIDTH, this.CENTER_LINE_COLOR, 1.0);

      for (const dir of info.connections) {
        this.drawDashedCenterLine(graphics, cellCenter, dir);
      }
    }

    // White edge lines removed per user request
    // graphics.lineStyle(this.EDGE_LINE_WIDTH, this.EDGE_LINE_COLOR, 1.0);
    // for (const dir of info.connections) {
    //   this.drawEdgeLines(graphics, cellCenter, dir);
    // }
  }

  private static drawDashedCenterLine(
    graphics: Phaser.GameObjects.Graphics,
    center: { x: number; y: number },
    direction: Direction
  ): void {
    const offset = this.getDirectionOffset(direction);
    const totalLength = this.EXTENSION_LENGTH;

    for (let dist = 0; dist < totalLength; dist += this.DASH_LENGTH + this.DASH_GAP) {
      const startDist = dist;
      const endDist = Math.min(dist + this.DASH_LENGTH, totalLength);

      const start = {
        x: center.x + offset.x * startDist,
        y: center.y + offset.y * startDist
      };
      const end = {
        x: center.x + offset.x * endDist,
        y: center.y + offset.y * endDist
      };

      graphics.beginPath();
      graphics.moveTo(start.x, start.y);
      graphics.lineTo(end.x, end.y);
      graphics.strokePath();
    }
  }

  private static drawEdgeLines(
    graphics: Phaser.GameObjects.Graphics,
    center: { x: number; y: number },
    direction: Direction
  ): void {
    const dirOffset = this.getDirectionOffset(direction);
    const perpDir = this.getPerpendicularDirection(direction);
    const perpOffset = this.getDirectionOffset(perpDir);

    for (const side of [-1, 1]) {
      const edgeStart = {
        x: center.x + perpOffset.x * this.EDGE_OFFSET * side,
        y: center.y + perpOffset.y * this.EDGE_OFFSET * side
      };

      const edgeEnd = {
        x: edgeStart.x + dirOffset.x * this.EXTENSION_LENGTH,
        y: edgeStart.y + dirOffset.y * this.EXTENSION_LENGTH
      };

      graphics.beginPath();
      graphics.moveTo(edgeStart.x, edgeStart.y);
      graphics.lineTo(edgeEnd.x, edgeEnd.y);
      graphics.strokePath();
    }
  }

  private static getDirectionOffset(direction: Direction): { x: number; y: number } {
    switch (direction) {
      case Direction.NORTH: return { x: 0, y: -1 };
      case Direction.SOUTH: return { x: 0, y: 1 };
      case Direction.EAST: return { x: 1, y: 0 };
      case Direction.WEST: return { x: -1, y: 0 };
      default: return { x: 0, y: 0 };
    }
  }

  private static getPerpendicularDirection(direction: Direction): Direction {
    switch (direction) {
      case Direction.NORTH:
      case Direction.SOUTH:
        return Direction.EAST;
      case Direction.EAST:
      case Direction.WEST:
        return Direction.NORTH;
      default:
        return Direction.NORTH;
    }
  }

  private static getAngleForDirection(direction: Direction): number {
    switch (direction) {
      case Direction.EAST: return 0;
      case Direction.SOUTH: return Math.PI / 2;
      case Direction.WEST: return Math.PI;
      case Direction.NORTH: return (3 * Math.PI) / 2;
      default: return 0;
    }
  }

  private static areOppositeDirections(dir1: Direction, dir2: Direction): boolean {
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

  private static arePerpendicular(dir1: Direction, dir2: Direction): boolean {
    // Cardinal perpendicular pairs
    const cardinalPerpendicular = [
      [Direction.NORTH, Direction.EAST],
      [Direction.NORTH, Direction.WEST],
      [Direction.SOUTH, Direction.EAST],
      [Direction.SOUTH, Direction.WEST],
      [Direction.EAST, Direction.NORTH],
      [Direction.EAST, Direction.SOUTH],
      [Direction.WEST, Direction.NORTH],
      [Direction.WEST, Direction.SOUTH]
    ];

    // Diagonal perpendicular pairs
    const diagonalPerpendicular = [
      [Direction.NE, Direction.NW],
      [Direction.NE, Direction.SE],
      [Direction.NW, Direction.SW],
      [Direction.SE, Direction.SW]
    ];

    const allPerpendicular = [...cardinalPerpendicular, ...diagonalPerpendicular];

    return allPerpendicular.some(pair =>
      (pair[0] === dir1 && pair[1] === dir2) ||
      (pair[0] === dir2 && pair[1] === dir1)
    );
  }
}
