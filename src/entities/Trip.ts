import Phaser from 'phaser';
import { GridCoord, DestinationColor } from '../types';

export class Trip {
  public id: string;
  public destinationId: string;          // Where trip originates
  public destinationPosition: GridCoord; // Trip location
  public color: DestinationColor;        // House color needed
  public sprite: Phaser.GameObjects.Graphics; // Map pin visual
  public countText?: Phaser.GameObjects.Text; // Trip count text
  public pinCenterX: number;             // Pin center X coordinate (for redrawing)
  public pinCenterY: number;             // Pin center Y coordinate (for redrawing)
  public createdAt: number;              // Phaser game time when created (for expiry/priority)
  public assignedCarId?: string;         // Car that picked up trip

  constructor(
    id: string,
    destinationId: string,
    destinationPosition: GridCoord,
    color: DestinationColor,
    sprite: Phaser.GameObjects.Graphics,
    pinCenterX: number,
    pinCenterY: number,
    createdAt: number
  ) {
    this.id = id;
    this.destinationId = destinationId;
    this.destinationPosition = destinationPosition;
    this.color = color;
    this.sprite = sprite;
    this.pinCenterX = pinCenterX;
    this.pinCenterY = pinCenterY;
    this.createdAt = createdAt;
  }

  destroy(): void {
    this.sprite.destroy();
    if (this.countText) {
      this.countText.destroy();
    }
  }
}
