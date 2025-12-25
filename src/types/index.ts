export interface GridCoord {
  x: number;
  y: number;
}

export interface WorldCoord {
  x: number;
  y: number;
}

export enum DestinationColor {
  RED = 'RED',
  BLUE = 'BLUE',
  GREEN = 'GREEN',
  PURPLE = 'PURPLE'
}

export enum BuildingType {
  HOUSE = 'HOUSE',
  DESTINATION = 'DESTINATION',
  ROAD_CREW = 'ROAD_CREW'
}

export enum Direction {
  NORTH = 'NORTH',  // Moving up (negative Y)
  SOUTH = 'SOUTH',  // Moving down (positive Y)
  EAST = 'EAST',    // Moving right (positive X)
  WEST = 'WEST',    // Moving left (negative X)
  NE = 'NE',        // Moving northeast (positive X, negative Y)
  NW = 'NW',        // Moving northwest (negative X, negative Y)
  SE = 'SE',        // Moving southeast (positive X, positive Y)
  SW = 'SW',        // Moving southwest (negative X, positive Y)
  NONE = 'NONE'     // Stationary or spawning
}

export interface PathNode {
  coord: GridCoord;
  g: number;
  h: number;
  f: number;
  parent: PathNode | null;
}

export type CarState =
  | 'idle'           // At home, available for trips
  | 'going_to_trip'  // Heading to destination to pick up trip
  | 'entering_destination'  // Animating into destination building
  | 'paused_at_destination'  // Hidden at destination for 3 seconds
  | 'rotating_at_destination' // Rotating 180° before leaving destination
  | 'exiting_destination'   // Animating out of destination to road
  | 'has_trip'       // Carrying trip, heading home
  | 'returning_home' // Returning home after delivery (no trip)
  | 'waiting'        // Blocked by traffic
  | 'traveling'      // Generic traveling (backward compatibility)
  | 'arrived';       // Reached destination (backward compatibility)

export interface IntersectionInfo {
  type: 'dead-end' | 'straight' | 'corner' | 't-junction' | 'crossroad';
  connections: Direction[];
}

export interface RoadSegment {
  id: string;                    // Format: "x1,y1-x2,y2"
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: 'horizontal' | 'vertical' | 'diagonal-ne-sw' | 'diagonal-nw-se';  // Supports cardinal and diagonal
}

export interface DragState {
  isDragging: boolean;
  startCell: GridCoord | null;
  currentCell: GridCoord | null;
  lastCell: GridCoord | null;
  isRightClick: boolean;
}

export interface RoadHealth {
  currentHealth: number;
  maxHealth: number;
  degradationStage: 'healthy' | 'damaged' | 'critical';
  tripCount: number;
}

export type CrewState =
  | 'idle'
  | 'pathfinding'
  | 'traveling'
  | 'repairing'
  | 'returning';

export interface CrewTarget {
  roadCoord: GridCoord;
  priority: number;
}
