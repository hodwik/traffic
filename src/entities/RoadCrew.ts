import Phaser from 'phaser';
import { Building } from './Building';
import { GridCoord, BuildingType, DestinationColor } from '../types';

export class RoadCrew extends Building {
  public crewIds: Set<string> = new Set();
  public maxCrews: number = 2;
  public lastDispatchTime: number = 0;

  constructor(
    id: string,
    position: GridCoord,
    sprite: Phaser.GameObjects.GameObject,
    drivewayEdge: { cell: GridCoord; direction: 'north' | 'south' | 'east' | 'west' }
  ) {
    super(id, BuildingType.ROAD_CREW, position, DestinationColor.PURPLE, sprite);
    this.size = { width: 2, height: 2 };
    this.drivewayEdge = drivewayEdge;
  }

  public canDispatchCrew(): boolean {
    return this.crewIds.size < this.maxCrews;
  }

  public registerCrew(crewId: string): void {
    this.crewIds.add(crewId);
  }

  public removeCrew(crewId: string): void {
    this.crewIds.delete(crewId);
  }
}
