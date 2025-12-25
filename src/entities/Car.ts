import Phaser from 'phaser';
import { GridCoord, WorldCoord, DestinationColor, CarState, Direction } from '../types';
import { CurveSegment } from '../utils/PathSmoother';

export class Car {
  public id: string;
  public color: DestinationColor;
  public currentPosition: WorldCoord;
  public currentCell: GridCoord;
  public path: GridCoord[];
  public pathIndex: number;
  public speed: number;
  public sprite: Phaser.GameObjects.Container;
  public sourceHouse: string;
  public targetDestination: string;
  public state: CarState;
  public direction: Direction;
  public queuedAtIntersections: Set<string> = new Set();  // Track which intersections this car is queued at
  public assignedTripId?: string;  // Trip currently assigned/carrying
  public isCarryingTrip: boolean = false;  // Has picked up trip flag

  // Rotation state for smooth turning
  public targetRotation: number = 0;
  public currentRotation: number = 0;
  public rotationSpeed: number = Math.PI;  // radians per second
  public isRotating: boolean = false;

  // Curve following state
  public smoothPath: CurveSegment[] | null = null;
  public currentSegmentIndex: number = 0;
  public segmentProgress: number = 0;

  // Destination animation state
  public destinationPausePosition?: WorldCoord;  // Where to return to after pause
  public destinationCenter?: WorldCoord;         // Destination building center
  public pauseTimeRemaining: number = 0;         // Milliseconds remaining in pause

  constructor(
    id: string,
    color: DestinationColor,
    startPosition: WorldCoord,
    startCell: GridCoord,
    path: GridCoord[],
    speed: number,
    sprite: Phaser.GameObjects.Container,
    sourceHouse: string,
    targetDestination: string
  ) {
    this.id = id;
    this.color = color;
    this.currentPosition = startPosition;
    this.currentCell = startCell;
    this.path = path;
    this.pathIndex = 1;  // Start at 1: car is at path[0], moving toward path[1]
    this.speed = speed;
    this.sprite = sprite;
    this.sourceHouse = sourceHouse;
    this.targetDestination = targetDestination;
    this.state = 'traveling';
    this.direction = Direction.NONE;
  }

  destroy(): void {
    this.sprite.destroy();
  }
}
