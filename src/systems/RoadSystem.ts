import Phaser from 'phaser';
import { GridCoord, IntersectionInfo, RoadSegment, RoadHealth } from '../types';
import { Road } from '../entities/Road';
import { GridSystem } from './GridSystem';
import { GRID_SIZE, COLORS, TRAFFIC_CONFIG, ROAD_DEGRADATION_CONFIG, ROAD_CREW_CONFIG } from '../config/Constants';
import { RoadRenderer } from '../utils/RoadRenderer';

interface CanPlaceResult {
  valid: boolean;
  reason?: string;
}

interface ITrafficSystem {
  getOccupancy(coord: GridCoord): number;
}

export class RoadSystem {
  private roads: Map<string, Road>;
  private adjacencyList: Map<string, Set<string>>;
  private gridSystem: GridSystem;
  private scene: Phaser.Scene;
  private occupiedCells: Set<string>;
  private trafficSystem?: ITrafficSystem;
  private intersectionCache: Map<string, IntersectionInfo>;
  private segments: Map<string, RoadSegment>;
  private roadHealth: Map<string, RoadHealth>;
  private roadRemovalCallbacks: Array<(coord: GridCoord) => void>;

  constructor(scene: Phaser.Scene, gridSystem: GridSystem) {
    this.scene = scene;
    this.gridSystem = gridSystem;
    this.roads = new Map();
    this.adjacencyList = new Map();
    this.occupiedCells = new Set();
    this.intersectionCache = new Map();
    this.segments = new Map();
    this.roadHealth = new Map();
    this.roadRemovalCallbacks = [];
  }

  getRoadCount(): number {
    return this.roads.size;
  }

  hasRoad(coord: GridCoord): boolean {
    const key = this.gridSystem.coordToString(coord);
    return this.roads.has(key);
  }

  onRoadRemoved(callback: (coord: GridCoord) => void): void {
    this.roadRemovalCallbacks.push(callback);
  }

  private notifyRoadRemoval(coord: GridCoord): void {
    for (const callback of this.roadRemovalCallbacks) {
      callback(coord);
    }
  }

  canPlaceRoad(coord: GridCoord): CanPlaceResult {
    if (!this.gridSystem.isValidGridPosition(coord)) {
      return { valid: false, reason: 'Out of bounds' };
    }

    const key = this.gridSystem.coordToString(coord);

    if (this.roads.has(key)) {
      return { valid: false, reason: 'Road already exists' };
    }

    if (this.occupiedCells.has(key)) {
      return { valid: false, reason: 'Cell occupied by building' };
    }

    if (this.roads.size === 0) {
      return { valid: true };
    }

    const neighbors = this.gridSystem.getNeighboringCells(coord);
    const hasAdjacentRoad = neighbors.some(n => this.hasRoad(n));

    if (!hasAdjacentRoad) {
      return { valid: false, reason: 'Must connect to existing road' };
    }

    return { valid: true };
  }

  placeRoad(coord: GridCoord): boolean {
    const check = this.canPlaceRoad(coord);
    if (!check.valid) {
      console.log('Cannot place road:', check.reason);
      return false;
    }

    const key = this.gridSystem.coordToString(coord);
    const worldPos = this.gridSystem.gridToWorld(coord);

    const roadSprite = this.scene.add.graphics();
    roadSprite.setPosition(0, 0);

    const intersectionInfo = RoadRenderer.detectIntersectionType(
      coord,
      this,
      this.gridSystem
    );
    RoadRenderer.renderRoad(
      roadSprite,
      worldPos,
      intersectionInfo,
      COLORS.ROAD
    );

    const road = new Road(coord, roadSprite);
    road.lastColor = COLORS.ROAD;
    road.lastIntersectionType = intersectionInfo.type;
    this.roads.set(key, road);

    if (!this.adjacencyList.has(key)) {
      this.adjacencyList.set(key, new Set());
    }

    const neighbors = this.gridSystem.getNeighboringCells(coord);
    for (const neighbor of neighbors) {
      const neighborKey = this.gridSystem.coordToString(neighbor);
      if (this.roads.has(neighborKey)) {
        this.adjacencyList.get(key)!.add(neighborKey);
        this.adjacencyList.get(neighborKey)!.add(key);
      }
    }

    this.invalidateIntersectionCache(coord);

    // Initialize health for new road
    this.initializeRoadHealth(coord);

    return true;
  }

  removeRoad(coord: GridCoord): void {
    const key = this.gridSystem.coordToString(coord);
    const road = this.roads.get(key);
    if (road) {
      road.destroy();
      this.roads.delete(key);

      const neighbors = this.adjacencyList.get(key);
      if (neighbors) {
        for (const neighborKey of neighbors) {
          this.adjacencyList.get(neighborKey)?.delete(key);
        }
        this.adjacencyList.delete(key);
      }

      this.invalidateIntersectionCache(coord);

      // Notify listeners that a road was removed
      this.notifyRoadRemoval(coord);

      // Clean up roadHealth to prevent memory leak
      this.roadHealth.delete(key);
    }
  }

  getNeighbors(coord: GridCoord): GridCoord[] {
    const key = this.gridSystem.coordToString(coord);
    const neighborKeys = this.adjacencyList.get(key);

    if (!neighborKeys) {
      return [];
    }

    return Array.from(neighborKeys).map(k => this.gridSystem.stringToCoord(k));
  }

  /**
   * Connect two cells bidirectionally in the road network.
   * Used for special nodes like driveway cells that need to be pathfindable
   * but aren't regular road segments.
   */
  public connectCells(cellA: GridCoord, cellB: GridCoord): void {
    const keyA = this.gridSystem.coordToString(cellA);
    const keyB = this.gridSystem.coordToString(cellB);

    // Add B to A's neighbors
    if (!this.adjacencyList.has(keyA)) {
      this.adjacencyList.set(keyA, new Set());
    }
    this.adjacencyList.get(keyA)!.add(keyB);

    // Add A to B's neighbors
    if (!this.adjacencyList.has(keyB)) {
      this.adjacencyList.set(keyB, new Set());
    }
    this.adjacencyList.get(keyB)!.add(keyA);

    console.log(`Connected cells ${keyA} <-> ${keyB}`);
  }

  // Create segment between two adjacent cardinal cells
  public addSegment(from: GridCoord, to: GridCoord): RoadSegment | null {
    const dx = Math.abs(to.x - from.x);
    const dy = Math.abs(to.y - from.y);

    // Must be cardinal (dx=0 XOR dy=0) and adjacent (distance=1)
    if (!((dx === 0 && dy === 1) || (dx === 1 && dy === 0))) {
      return null;
    }

    // Check if segment already exists (bidirectional)
    const segmentId = this.makeSegmentId(from, to);
    if (this.segments.has(segmentId)) {
      return this.segments.get(segmentId)!;
    }

    // Create segment
    const segment: RoadSegment = {
      id: segmentId,
      x1: from.x,
      y1: from.y,
      x2: to.x,
      y2: to.y,
      type: dx === 0 ? 'vertical' : 'horizontal'
    };

    this.segments.set(segment.id, segment);

    // Ensure both cells exist as roads
    this.ensureRoadCell(from);
    this.ensureRoadCell(to);

    // Link segment to both cells
    const road1 = this.roads.get(this.gridSystem.coordToString(from));
    const road2 = this.roads.get(this.gridSystem.coordToString(to));

    if (road1 && !road1.segments.includes(segment.id)) {
      road1.segments.push(segment.id);
      road1.needsRedraw = true;
    }
    if (road2 && !road2.segments.includes(segment.id)) {
      road2.segments.push(segment.id);
      road2.needsRedraw = true;
    }

    // Update adjacency list for pathfinding
    const key1 = this.gridSystem.coordToString(from);
    const key2 = this.gridSystem.coordToString(to);
    this.adjacencyList.get(key1)!.add(key2);
    this.adjacencyList.get(key2)!.add(key1);

    this.invalidateIntersectionCache(from);
    this.invalidateIntersectionCache(to);

    return segment;
  }

  public removeSegment(segmentId: string): boolean {
    const segment = this.segments.get(segmentId);
    if (!segment) return false;

    const coord1 = { x: segment.x1, y: segment.y1 };
    const coord2 = { x: segment.x2, y: segment.y2 };

    // Remove from both cells
    this.unlinkSegmentFromCell(coord1, segmentId);
    this.unlinkSegmentFromCell(coord2, segmentId);

    // Update adjacency
    const key1 = this.gridSystem.coordToString(coord1);
    const key2 = this.gridSystem.coordToString(coord2);
    this.adjacencyList.get(key1)?.delete(key2);
    this.adjacencyList.get(key2)?.delete(key1);

    // Remove segment
    this.segments.delete(segmentId);

    this.invalidateIntersectionCache(coord1);
    this.invalidateIntersectionCache(coord2);

    return true;
  }

  public ensureRoadCell(coord: GridCoord): void {
    const key = this.gridSystem.coordToString(coord);
    if (!this.roads.has(key)) {
      const worldPos = this.gridSystem.gridToWorld(coord);
      const roadSprite = this.scene.add.graphics();
      roadSprite.setPosition(0, 0);

      const road = new Road(coord, roadSprite);
      this.roads.set(key, road);

      if (!this.adjacencyList.has(key)) {
        this.adjacencyList.set(key, new Set());
      }
    }
  }

  private unlinkSegmentFromCell(coord: GridCoord, segmentId: string): void {
    const key = this.gridSystem.coordToString(coord);
    const road = this.roads.get(key);

    if (road) {
      road.segments = road.segments.filter(id => id !== segmentId);
      road.needsRedraw = true;

      // If no segments left, remove the road cell
      if (road.segments.length === 0) {
        this.removeRoad(coord);
      }
    }
  }

  private makeSegmentId(from: GridCoord, to: GridCoord): string {
    // Normalize: smaller coords first for consistency
    if (from.x < to.x || (from.x === to.x && from.y < to.y)) {
      return `${from.x},${from.y}-${to.x},${to.y}`;
    }
    return `${to.x},${to.y}-${from.x},${from.y}`;
  }

  public placeRoadSegment(from: GridCoord, to: GridCoord): boolean {
    // Validation checks
    if (!this.gridSystem.isValidGridPosition(from) ||
        !this.gridSystem.isValidGridPosition(to)) {
      return false;
    }

    const key1 = this.gridSystem.coordToString(from);
    const key2 = this.gridSystem.coordToString(to);

    if (this.occupiedCells.has(key1) || this.occupiedCells.has(key2)) {
      return false;
    }

    const segment = this.addSegment(from, to);
    return segment !== null;
  }

  private invalidateIntersectionCache(coord: GridCoord): void {
    const key = this.gridSystem.coordToString(coord);
    this.intersectionCache.delete(key);

    const neighbors = this.gridSystem.getNeighboringCells(coord);
    for (const neighbor of neighbors) {
      if (this.hasRoad(neighbor)) {
        const neighborKey = this.gridSystem.coordToString(neighbor);
        this.intersectionCache.delete(neighborKey);
        const neighborRoad = this.roads.get(neighborKey);
        if (neighborRoad) {
          neighborRoad.needsRedraw = true;
        }
      }
    }
  }

  markCellOccupied(coord: GridCoord): void {
    const key = this.gridSystem.coordToString(coord);
    this.occupiedCells.add(key);
  }

  isCellOccupied(coord: GridCoord): boolean {
    const key = this.gridSystem.coordToString(coord);
    return this.occupiedCells.has(key);
  }

  setTrafficSystem(trafficSystem: ITrafficSystem): void {
    this.trafficSystem = trafficSystem;
  }

  updateRoadVisuals(): void {
    if (!this.trafficSystem) {
      return;
    }

    for (const [key, road] of this.roads) {
      const occupancy = this.trafficSystem.getOccupancy(road.position);
      const health = this.roadHealth.get(key);

      let color: number;

      // Priority 1: Health-based color (overrides traffic)
      if (health) {
        if (health.degradationStage === 'critical') {
          color = ROAD_DEGRADATION_CONFIG.CRITICAL_COLOR;
        } else if (health.degradationStage === 'damaged') {
          color = ROAD_DEGRADATION_CONFIG.DAMAGED_COLOR;
        } else {
          // Healthy roads use traffic-based colors
          if (occupancy === 0) {
            color = TRAFFIC_CONFIG.CONGESTION_COLORS.EMPTY;
          } else if (occupancy === 1) {
            color = TRAFFIC_CONFIG.CONGESTION_COLORS.LIGHT;
          } else if (occupancy === 2) {
            color = TRAFFIC_CONFIG.CONGESTION_COLORS.MEDIUM;
          } else {
            color = TRAFFIC_CONFIG.CONGESTION_COLORS.HEAVY;
          }
        }
      } else {
        // Fallback to traffic colors if no health data
        if (occupancy === 0) {
          color = TRAFFIC_CONFIG.CONGESTION_COLORS.EMPTY;
        } else if (occupancy === 1) {
          color = TRAFFIC_CONFIG.CONGESTION_COLORS.LIGHT;
        } else if (occupancy === 2) {
          color = TRAFFIC_CONFIG.CONGESTION_COLORS.MEDIUM;
        } else {
          color = TRAFFIC_CONFIG.CONGESTION_COLORS.HEAVY;
        }
      }

      if (road.lastColor !== color || road.needsRedraw) {
        let intersectionInfo = this.intersectionCache.get(key);
        if (!intersectionInfo) {
          intersectionInfo = RoadRenderer.detectIntersectionType(
            road.position,
            this,
            this.gridSystem
          );
          this.intersectionCache.set(key, intersectionInfo);
        }

        const worldPos = this.gridSystem.gridToWorld(road.position);
        RoadRenderer.renderRoad(
          road.sprite,
          worldPos,
          intersectionInfo,
          color
        );

        road.lastColor = color;
        road.needsRedraw = false;
      }
    }
  }

  // Road health management methods
  public initializeRoadHealth(coord: GridCoord): void {
    const key = this.gridSystem.coordToString(coord);
    if (!this.roadHealth.has(key)) {
      this.roadHealth.set(key, {
        currentHealth: ROAD_DEGRADATION_CONFIG.MAX_HEALTH,
        maxHealth: ROAD_DEGRADATION_CONFIG.MAX_HEALTH,
        degradationStage: 'healthy',
        tripCount: 0
      });
    }
  }

  public degradeRoad(coord: GridCoord): void {
    const key = this.gridSystem.coordToString(coord);
    const health = this.roadHealth.get(key);

    if (!health) {
      this.initializeRoadHealth(coord);
      return;
    }

    health.currentHealth = Math.max(0, health.currentHealth - ROAD_DEGRADATION_CONFIG.DEGRADATION_PER_TRIP);
    health.tripCount++;

    if (health.currentHealth === 0) {
      health.degradationStage = 'critical';
      this.removeRoadFromDegradation(coord);
    } else if (health.currentHealth <= ROAD_DEGRADATION_CONFIG.CRITICAL_THRESHOLD) {
      health.degradationStage = 'critical';
    } else if (health.currentHealth <= ROAD_DEGRADATION_CONFIG.DAMAGED_THRESHOLD) {
      health.degradationStage = 'damaged';
    }

    const road = this.roads.get(key);
    if (road) {
      road.health = health.currentHealth;
      road.needsRedraw = true;
    }
  }

  private removeRoadFromDegradation(coord: GridCoord): void {
    console.log(`Road at (${coord.x}, ${coord.y}) destroyed by degradation`);
    this.removeRoad(coord);
    // TODO: Notify TrafficSystem to reroute cars
  }

  public repairRoad(coord: GridCoord, amount: number): boolean {
    const key = this.gridSystem.coordToString(coord);
    const health = this.roadHealth.get(key);

    if (!health) return false;

    if (health.currentHealth === 0 && !this.hasRoad(coord)) {
      this.placeRoad(coord);  // Rebuild destroyed road
    }

    health.currentHealth = Math.min(health.maxHealth, health.currentHealth + amount);

    if (health.currentHealth > ROAD_DEGRADATION_CONFIG.DAMAGED_THRESHOLD) {
      health.degradationStage = 'healthy';
    } else if (health.currentHealth > ROAD_DEGRADATION_CONFIG.CRITICAL_THRESHOLD) {
      health.degradationStage = 'damaged';
    }

    const road = this.roads.get(key);
    if (road) {
      road.health = health.currentHealth;
      road.needsRedraw = true;
    }

    return health.currentHealth >= health.maxHealth;
  }

  public getRoadHealth(coord: GridCoord): RoadHealth | null {
    const key = this.gridSystem.coordToString(coord);
    return this.roadHealth.get(key) || null;
  }

  public getAllDamagedRoads(): GridCoord[] {
    const damaged: GridCoord[] = [];

    for (const [key, health] of this.roadHealth) {
      if (health.currentHealth < ROAD_CREW_CONFIG.MIN_HEALTH_TO_DISPATCH) {
        damaged.push(this.gridSystem.stringToCoord(key));
      }
    }

    return damaged.sort((a, b) => {
      const healthA = this.roadHealth.get(this.gridSystem.coordToString(a))!.currentHealth;
      const healthB = this.roadHealth.get(this.gridSystem.coordToString(b))!.currentHealth;
      return healthA - healthB;  // Worst first
    });
  }
}
