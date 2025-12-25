import Phaser from 'phaser';
import { GridCoord } from '../types';

export class Road {
  public position: GridCoord;
  public sprite: Phaser.GameObjects.Graphics;
  public lastColor?: number;
  public needsRedraw: boolean = false;
  public lastIntersectionType?: string;
  public segments: string[] = [];  // Array of segment IDs
  public health: number = 100;     // Current health (0-100)

  constructor(position: GridCoord, sprite: Phaser.GameObjects.Graphics) {
    this.position = position;
    this.sprite = sprite;
  }

  destroy(): void {
    this.sprite.destroy();
  }
}
