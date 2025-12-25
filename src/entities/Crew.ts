import Phaser from 'phaser';
import { GridCoord, WorldCoord, CrewState, Direction } from '../types';
import { CurveSegment } from '../utils/PathSmoother';

export class Crew {
  public id: string;
  public currentPosition: WorldCoord;
  public currentCell: GridCoord;
  public path: GridCoord[];
  public pathIndex: number;
  public speed: number;
  public sprite: Phaser.GameObjects.Container;
  public sourceBuilding: string;
  public targetRoad: GridCoord | null;
  public state: CrewState;
  public direction: Direction;
  public repairStartTime: number = 0;
  public targetRotation: number = 0;
  public currentRotation: number = 0;
  public rotationSpeed: number = Math.PI;
  public smoothPath: CurveSegment[] | null = null;
  public currentSegmentIndex: number = 0;
  public segmentProgress: number = 0;

  constructor(
    id: string,
    startPosition: WorldCoord,
    startCell: GridCoord,
    path: GridCoord[],
    speed: number,
    sprite: Phaser.GameObjects.Container,
    sourceBuilding: string
  ) {
    this.id = id;
    this.currentPosition = startPosition;
    this.currentCell = startCell;
    this.path = path;
    this.pathIndex = 1;
    this.speed = speed;
    this.sprite = sprite;
    this.sourceBuilding = sourceBuilding;
    this.targetRoad = null;
    this.state = 'idle';
    this.direction = Direction.NONE;
  }

  destroy(): void {
    this.sprite.destroy();
  }
}
