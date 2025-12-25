import Phaser from 'phaser';
import { GridCoord, BuildingType, DestinationColor } from '../types';

export class Building {
  public id: string;
  public type: BuildingType;
  public position: GridCoord;
  public color: DestinationColor;
  public sprite: Phaser.GameObjects.GameObject;
  public size: { width: number; height: number } = { width: 1, height: 1 }; // Grid cells
  public drivewayEdge?: { cell: GridCoord; direction: 'north' | 'south' | 'east' | 'west' };

  constructor(
    id: string,
    type: BuildingType,
    position: GridCoord,
    color: DestinationColor,
    sprite: Phaser.GameObjects.GameObject
  ) {
    this.id = id;
    this.type = type;
    this.position = position;
    this.color = color;
    this.sprite = sprite;
  }

  destroy(): void {
    this.sprite.destroy();
  }
}
