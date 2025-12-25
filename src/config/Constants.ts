export const GRID_SIZE = 64;
export const GRID_WIDTH = 20;
export const GRID_HEIGHT = 15;

export const GAME_WIDTH = GRID_WIDTH * GRID_SIZE;
export const GAME_HEIGHT = GRID_HEIGHT * GRID_SIZE;

export const COLORS = {
  RED: 0xEF4444,     // Warm red (Tailwind red-500)
  BLUE: 0x3B82F6,    // Vibrant blue (Tailwind blue-500)
  GREEN: 0x10B981,   // Fresh emerald (Tailwind emerald-500)
  YELLOW: 0xF59E0B,  // Warm amber (Tailwind amber-500)
  PURPLE: 0xA855F7,  // Pretty purple (Tailwind purple-500)
  ROAD: 0x6B7280,    // Medium gray (revamp style)
  GRID: 0xCCCCCC,    // Light gray
  BACKGROUND: 0x86EFAC  // Light green grass
};

// House color from revamp
export const HOUSE_COLOR = 0xD4A574;  // Beige/tan for buildings

// Road Crew building color
export const ROAD_CREW_COLOR = 0xFF8C00;  // Dark orange

// Road degradation configuration
export const ROAD_DEGRADATION_CONFIG = {
  MAX_HEALTH: 100,
  DEGRADATION_PER_TRIP: 5,      // Health lost per car
  DAMAGED_THRESHOLD: 60,        // Orange below this
  CRITICAL_THRESHOLD: 30,       // Red below this
  REPAIR_RATE: 20,              // Health/second
  HEALTHY_COLOR: 0x6B7280,
  DAMAGED_COLOR: 0xFF8800,
  CRITICAL_COLOR: 0xFF0000,
};

// Road Crew configuration
export const ROAD_CREW_CONFIG = {
  SIZE: 2,
  MAX_CREWS: 2,
  CREW_SPEED: 80,
  DISPATCH_INTERVAL: 3000,      // Check every 3s
  MIN_HEALTH_TO_DISPATCH: 70,
};

export const SPAWN_INTERVALS = {
  HOUSE: 15000,
  TRIP: 10000,      // Trip generation every 10 seconds
  ROAD_GRANT: 30000
};

export const STARTING_ROADS = 25;
export const ROADS_PER_GRANT = 5;
export const CAR_SPEED = 100;
export const WIN_CONDITION_DELIVERIES = 50;
export const LOSE_CONDITION_WAIT_TIME = 60000;

export const LANE_CONFIG = {
  OFFSET_FRACTION: 0.25,  // Lane offset as fraction of GRID_SIZE
  MAX_CARS_PER_DIRECTION: 1,  // Strict 1 car per direction per cell
};

export const TRAFFIC_CONFIG = {
  MAX_CARS_PER_CELL: 2,  // Now 2 max (opposite directions)
  SPEED_MULTIPLIERS: {
    EMPTY: 1.0,
    LIGHT: 1.0,
    MEDIUM: 0.8,  // Less aggressive slowdown with lanes
    HEAVY: 0.5
  },
  TURN_SLOWDOWN: 0.65,         // 35% speed reduction before turns
  T_JUNCTION_SLOWDOWN: 0.75,   // 25% speed reduction at T-intersections (3 connections)
  CROSSROAD_SLOWDOWN: 0.6,     // 40% speed reduction at 4-way intersections (4+ connections)
  CONGESTION_COLORS: {
    EMPTY: 0x6B7280,    // Match revamp gray (was 0x444444)
    LIGHT: 0x6B7280,    // Keep same gray (was 0x555555)
    MEDIUM: 0xff8800,   // Keep orange
    HEAVY: 0xff0000     // Keep red
  }
};

// Helper to darken colors - inline version for constants
const darkenColorInline = (color: number, factor: number = 0.3): number => {
  const r = Math.floor(((color >> 16) & 0xFF) * (1 - factor));
  const g = Math.floor(((color >> 8) & 0xFF) * (1 - factor));
  const b = Math.floor((color & 0xFF) * (1 - factor));
  return (r << 16) | (g << 8) | b;
};

export const ROAD_STYLE = {
  WIDTH: 48,
  BORDER_WIDTH: 4,
  BORDER_COLOR: darkenColorInline(0x6B7280, 0.4),  // Darker version of road gray
  ROAD_COLOR: 0x6B7280,  // Base road color (overridden by traffic)
  MARKING_COLOR: 0xFBBF24,
  CORNER_RADIUS: 24,
  DASH_LENGTH: 8,
  DASH_GAP: 8
};

// Smooth car turning configuration
export const CURVE_CONFIG = {
  SAMPLES_PER_CURVE: 8,          // Number of interpolation points per curve
  CONTROL_POINT_OFFSET: 0.15,    // Control point offset for Bezier curves (fraction of grid)
};

export const ROTATION_CONFIG = {
  BASE_SPEED: Math.PI,                // 180° per second base rotation speed
  START_DISTANCE: GRID_SIZE * 0.6,    // Start rotating when 60% of grid cell away from turn
  SNAP_THRESHOLD: 0.01,               // Snap to target when within 0.01 radians
};
