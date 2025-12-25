import { GridCoord, PathNode } from '../types';
import { RoadSystem } from './RoadSystem';
import { GridSystem } from './GridSystem';
import { PriorityQueue } from '../utils/PriorityQueue';

export class PathfindingSystem {
  private roadSystem: RoadSystem;
  private gridSystem: GridSystem;

  constructor(roadSystem: RoadSystem, gridSystem: GridSystem) {
    this.roadSystem = roadSystem;
    this.gridSystem = gridSystem;
  }

  findPath(from: GridCoord, to: GridCoord): GridCoord[] | null {
    const startRoad = this.findNearestRoad(from);
    const endRoad = this.findNearestRoad(to);

    console.log(`=== PATHFINDING DEBUG ===`);
    console.log(`  Requested: from (${from.x},${from.y}) to (${to.x},${to.y})`);
    console.log(`  Start road: (${startRoad?.x},${startRoad?.y})`);
    console.log(`  End road: (${endRoad?.x},${endRoad?.y})`);
    console.log(`  Destination is road? ${this.roadSystem.hasRoad(to)}`);
    if (this.roadSystem.hasRoad(to)) {
      const neighbors = this.roadSystem.getNeighbors(to);
      console.log(`  Destination neighbors: ${JSON.stringify(neighbors)}`);
    }

    if (!startRoad || !endRoad) {
      return null;
    }

    const openSet = new PriorityQueue<PathNode>();
    const closedSet = new Set<string>();
    const cameFrom = new Map<string, GridCoord>();

    const startKey = this.gridSystem.coordToString(startRoad);
    const goalKey = this.gridSystem.coordToString(endRoad);

    const startNode: PathNode = {
      coord: startRoad,
      g: 0,
      h: this.heuristic(startRoad, endRoad),
      f: this.heuristic(startRoad, endRoad),
      parent: null
    };

    openSet.enqueue(startNode, startNode.f);

    while (!openSet.isEmpty()) {
      const current = openSet.dequeue()!;
      const currentKey = this.gridSystem.coordToString(current.coord);

      if (currentKey === goalKey) {
        const path = this.reconstructPath(current);
        console.log(`  A* completed: path length = ${path.length}`);
        if (path.length > 0) {
          console.log(`  Path start: (${path[0].x},${path[0].y})`);
          console.log(`  Path end: (${path[path.length-1].x},${path[path.length-1].y})`);
          console.log(`  Path reaches requested destination? ${path[path.length-1].x === to.x && path[path.length-1].y === to.y}`);
        }

        // Validate path reaches the exact destination
        if (path && path.length > 0) {
          const pathEnd = path[path.length - 1];
          const reachedDestination = (pathEnd.x === to.x && pathEnd.y === to.y);

          if (!reachedDestination) {
            console.warn(`  Path ended at (${pathEnd.x},${pathEnd.y}) but destination is (${to.x},${to.y})`);

            // Check if destination is a valid road connected to the path end
            if (this.roadSystem.hasRoad(to)) {
              const neighbors = this.roadSystem.getNeighbors(to);
              const isConnectedToPathEnd = neighbors.some(n => n.x === pathEnd.x && n.y === pathEnd.y);

              if (isConnectedToPathEnd) {
                console.log(`  Appending destination (${to.x},${to.y}) to path`);
                path.push(to);
              } else {
                console.error(`  Destination (${to.x},${to.y}) is not connected to path end (${pathEnd.x},${pathEnd.y})`);
              }
            } else {
              console.warn(`  Destination (${to.x},${to.y}) is not registered as a road - cannot append`);
            }
          }
        }

        console.log(`=== END PATHFINDING DEBUG ===`);
        return path;
      }

      closedSet.add(currentKey);

      const neighbors = this.roadSystem.getNeighbors(current.coord);

      for (const neighbor of neighbors) {
        const neighborKey = this.gridSystem.coordToString(neighbor);

        if (closedSet.has(neighborKey)) {
          continue;
        }

        const g = current.g + 1;
        const h = this.heuristic(neighbor, endRoad);
        const f = g + h;

        const neighborNode: PathNode = {
          coord: neighbor,
          g,
          h,
          f,
          parent: current
        };

        openSet.enqueue(neighborNode, f);
      }
    }

    console.log(`  A* failed: no path found`);
    console.log(`=== END PATHFINDING DEBUG ===`);
    return null;
  }

  private heuristic(a: GridCoord, b: GridCoord): number {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  private reconstructPath(node: PathNode): GridCoord[] {
    const path: GridCoord[] = [];
    let current: PathNode | null = node;

    while (current !== null) {
      path.unshift(current.coord);
      current = current.parent;
    }

    return path;
  }

  public findNearestRoad(coord: GridCoord): GridCoord | null {
    if (this.roadSystem.hasRoad(coord)) {
      return coord;
    }

    const neighbors = this.gridSystem.getNeighboringCells(coord);
    for (const neighbor of neighbors) {
      if (this.roadSystem.hasRoad(neighbor)) {
        return neighbor;
      }
    }

    return null;
  }
}
