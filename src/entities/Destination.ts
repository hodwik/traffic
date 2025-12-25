import Phaser from 'phaser';
import { Building } from './Building';
import { GridCoord, BuildingType, DestinationColor } from '../types';

export class Destination extends Building {
  public carsDelivered: number = 0;

  constructor(
    id: string,
    position: GridCoord,
    color: DestinationColor,
    sprite: Phaser.GameObjects.GameObject,
    drivewayEdge: { cell: GridCoord; direction: 'north' | 'south' | 'east' | 'west' }
  ) {
    super(id, BuildingType.DESTINATION, position, color, sprite);
    this.size = { width: 2, height: 2 };
    this.drivewayEdge = drivewayEdge;
  }
}
