import { GridCoord, WorldCoord, Direction } from '../types';
import { GridSystem } from '../systems/GridSystem';
import { GRID_SIZE } from '../config/Constants';

export interface CurveSegment {
  type: 'line' | 'curve';
  startGrid: GridCoord;
  endGrid: GridCoord;

  // For curves only
  controlPoint?: WorldCoord;
  interpolationPoints?: WorldCoord[];
  curveLength?: number;
}

export class PathSmoother {
  private static readonly CURVE_SAMPLES = 8; // Points to sample per curve
  private static readonly CONTROL_POINT_OFFSET = 0.15; // Fraction of grid size

  /**
   * Detect if a waypoint represents a turning point
   */
  static isTurn(
    prev: GridCoord,
    current: GridCoord,
    next: GridCoord,
    gridSystem: GridSystem
  ): boolean {
    const dir1 = gridSystem.calculateDirection(prev, current);
    const dir2 = gridSystem.calculateDirection(current, next);

    // It's a turn if directions are different and not opposite
    if (dir1 === dir2) return false;

    return !gridSystem.areOppositeDirections(dir1, dir2);
  }

  /**
   * Generate control point for quadratic Bezier curve
   */
  static generateControlPoint(
    prevCell: GridCoord,
    turnCell: GridCoord,
    nextCell: GridCoord,
    gridSystem: GridSystem
  ): WorldCoord {
    // Get world position of turn cell center
    const turnWorld = gridSystem.gridToWorld(turnCell);
    const center = {
      x: turnWorld.x + GRID_SIZE / 2,
      y: turnWorld.y + GRID_SIZE / 2
    };

    // Calculate direction vectors
    const dir1 = gridSystem.calculateDirection(prevCell, turnCell);
    const dir2 = gridSystem.calculateDirection(turnCell, nextCell);

    // Get offset vectors for each direction
    const offset1 = this.getDirectionVector(dir1);
    const offset2 = this.getDirectionVector(dir2);

    // Control point is offset toward the "outer" side of the turn
    // Average the two direction vectors and apply offset
    const offsetX = (offset1.x + offset2.x) * GRID_SIZE * this.CONTROL_POINT_OFFSET;
    const offsetY = (offset1.y + offset2.y) * GRID_SIZE * this.CONTROL_POINT_OFFSET;

    return {
      x: center.x + offsetX,
      y: center.y + offsetY
    };
  }

  /**
   * Sample points along a quadratic Bezier curve
   * Formula: B(t) = (1-t)²P₀ + 2(1-t)tP₁ + t²P₂
   */
  static sampleBezierCurve(
    start: WorldCoord,
    control: WorldCoord,
    end: WorldCoord,
    samples: number
  ): WorldCoord[] {
    const points: WorldCoord[] = [];

    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const oneMinusT = 1 - t;

      // Quadratic Bezier formula
      const x = oneMinusT * oneMinusT * start.x +
                2 * oneMinusT * t * control.x +
                t * t * end.x;
      const y = oneMinusT * oneMinusT * start.y +
                2 * oneMinusT * t * control.y +
                t * t * end.y;

      points.push({ x, y });
    }

    return points;
  }

  /**
   * Calculate approximate length of a curve segment
   */
  private static estimateCurveLength(points: WorldCoord[]): number {
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      const dx = points[i].x - points[i - 1].x;
      const dy = points[i].y - points[i - 1].y;
      length += Math.sqrt(dx * dx + dy * dy);
    }
    return length;
  }

  /**
   * Calculate curve start point (40% into approach cell)
   */
  private static calculateCurveStartPoint(
    prevCell: GridCoord,
    turnCell: GridCoord,
    gridSystem: GridSystem
  ): WorldCoord {
    const prevWorld = gridSystem.gridToWorld(prevCell);
    const turnWorld = gridSystem.gridToWorld(turnCell);

    const prevCenter = {
      x: prevWorld.x + GRID_SIZE / 2,
      y: prevWorld.y + GRID_SIZE / 2
    };
    const turnCenter = {
      x: turnWorld.x + GRID_SIZE / 2,
      y: turnWorld.y + GRID_SIZE / 2
    };

    // Start curve 40% of the way from prev center to turn center
    const t = 0.6; // Start 60% toward the turn
    return {
      x: prevCenter.x + (turnCenter.x - prevCenter.x) * t,
      y: prevCenter.y + (turnCenter.y - prevCenter.y) * t
    };
  }

  /**
   * Calculate curve end point (60% into exit cell)
   */
  private static calculateCurveEndPoint(
    turnCell: GridCoord,
    nextCell: GridCoord,
    gridSystem: GridSystem
  ): WorldCoord {
    const turnWorld = gridSystem.gridToWorld(turnCell);
    const nextWorld = gridSystem.gridToWorld(nextCell);

    const turnCenter = {
      x: turnWorld.x + GRID_SIZE / 2,
      y: turnWorld.y + GRID_SIZE / 2
    };
    const nextCenter = {
      x: nextWorld.x + GRID_SIZE / 2,
      y: nextWorld.y + GRID_SIZE / 2
    };

    // End curve 40% of the way from turn center to next center
    const t = 0.4;
    return {
      x: turnCenter.x + (nextCenter.x - turnCenter.x) * t,
      y: turnCenter.y + (nextCenter.y - turnCenter.y) * t
    };
  }

  /**
   * Build smooth path segments from grid waypoints
   */
  static buildSmoothPath(
    gridPath: GridCoord[],
    gridSystem: GridSystem
  ): CurveSegment[] {
    const segments: CurveSegment[] = [];

    if (gridPath.length < 2) return segments;

    for (let i = 0; i < gridPath.length - 1; i++) {
      const current = gridPath[i];
      const next = gridPath[i + 1];
      const prev = i > 0 ? gridPath[i - 1] : null;
      const afterNext = i < gridPath.length - 2 ? gridPath[i + 2] : null;

      // Check if next waypoint is a turn
      if (afterNext && this.isTurn(current, next, afterNext, gridSystem)) {
        // Create curved segment
        const curveStart = this.calculateCurveStartPoint(current, next, gridSystem);
        const curveEnd = this.calculateCurveEndPoint(next, afterNext, gridSystem);
        const control = this.generateControlPoint(current, next, afterNext, gridSystem);
        const points = this.sampleBezierCurve(curveStart, control, curveEnd, this.CURVE_SAMPLES);
        const length = this.estimateCurveLength(points);

        segments.push({
          type: 'curve',
          startGrid: current,
          endGrid: next,
          controlPoint: control,
          interpolationPoints: points,
          curveLength: length
        });
      } else {
        // Straight segment
        segments.push({
          type: 'line',
          startGrid: current,
          endGrid: next
        });
      }
    }

    return segments;
  }

  /**
   * Get direction vector for a given direction
   */
  private static getDirectionVector(direction: Direction): { x: number; y: number } {
    switch (direction) {
      case Direction.NORTH: return { x: 0, y: -1 };
      case Direction.SOUTH: return { x: 0, y: 1 };
      case Direction.EAST: return { x: 1, y: 0 };
      case Direction.WEST: return { x: -1, y: 0 };
      case Direction.NE: return { x: 1, y: -1 };
      case Direction.NW: return { x: -1, y: -1 };
      case Direction.SE: return { x: 1, y: 1 };
      case Direction.SW: return { x: -1, y: 1 };
      default: return { x: 0, y: 0 };
    }
  }
}
