import Phaser from 'phaser';
import { Building } from './Building';
import { GridCoord, BuildingType, DestinationColor } from '../types';

export class House extends Building {
  public lastCarSpawnTime: number = 0;
  public maxCars: number = 2;             // Max cars per house
  public carIds: Set<string> = new Set(); // IDs of cars belonging to this house
  public availableCars: number = 2;       // Cars currently at home (idle)

  constructor(
    id: string,
    position: GridCoord,
    color: DestinationColor,
    sprite: Phaser.GameObjects.Shape
  ) {
    super(id, BuildingType.HOUSE, position, color, sprite);
  }

  public canSpawnCar(): boolean {
    return this.carIds.size < this.maxCars && this.availableCars > 0;
  }

  public registerCar(carId: string): void {
    this.carIds.add(carId);
    this.availableCars = Math.max(0, this.availableCars - 1);
  }

  public carReturned(carId: string): void {
    if (this.carIds.has(carId)) {
      this.availableCars = Math.min(this.maxCars, this.availableCars + 1);
    }
  }

  public removeCar(carId: string): void {
    // Only replenish if car was actually tracked (prevent double-counting)
    if (this.carIds.has(carId)) {
      this.carIds.delete(carId);
      // Restore available car slot
      this.availableCars = Math.min(this.maxCars, this.availableCars + 1);
    }
  }
}
