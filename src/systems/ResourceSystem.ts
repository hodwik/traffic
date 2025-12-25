import { STARTING_ROADS, ROADS_PER_GRANT } from '../config/Constants';

export class ResourceSystem {
  private availableRoads: number;

  constructor(startingRoads: number = STARTING_ROADS) {
    this.availableRoads = startingRoads;
  }

  canAffordRoad(): boolean {
    return this.availableRoads > 0;
  }

  consumeRoad(): boolean {
    if (!this.canAffordRoad()) {
      return false;
    }
    this.availableRoads--;
    return true;
  }

  addRoads(count: number = ROADS_PER_GRANT): void {
    this.availableRoads += count;
  }

  getRemainingRoads(): number {
    return this.availableRoads;
  }

  setRoads(count: number): void {
    this.availableRoads = count;
  }
}
