# Motors

A Mini Motorways-inspired traffic simulation game built with TypeScript and Phaser 3.

## Core Mechanic

**Every road you place must connect to an existing road.** You cannot place isolated road segments!

## Game Overview

Build a road network to connect houses (small squares) to matching colored destinations (circles). Cars will spawn from houses and travel along your roads to reach their destinations. Plan carefully - you have limited roads!

## Features

- **Grid-based road placement** with connectivity constraint
- **Multiple destination colors** (Red, Blue, Green, Yellow)
- **Limited resources** - Strategic road placement required
- **Traffic simulation** - Cars pathfind through your road network
- **Real-time feedback** - Visual indicators for valid/invalid placements

## How to Play

1. **Start the game** - You begin with 2 houses and 2 destinations (RED and BLUE)
2. **Place roads** - Click/drag on grid cells to place roads
   - Your first road can go anywhere
   - All subsequent roads MUST connect to existing roads
   - You start with 25 roads (+5 every 30 seconds)
3. **Connect buildings** - Create paths from houses to matching colored destinations
4. **Watch traffic flow** - Cars automatically spawn and follow your roads
5. **Track progress** - Monitor deliveries and active cars in the UI

## Controls

- **Left Click/Drag**: Place road segments (costs 1 road per segment)
- **Right Click/Drag**: Erase road segments
- Roads must be adjacent to existing roads (up/down/left/right)

## Visual Guide

- **Grid**: Faint gray lines on green background
- **Roads**: Gray rectangles (turn orange/red when congested)
- **Houses**: Tan/beige squares with white border
- **Destinations**: Colored circles with white border
- **Cars**: Small colored circles that move along roads in lanes
- **Trips**: White squares at destinations (turn yellow and pulse if waiting 5+ seconds)
- **Feedback**: Green flash = success, Red flash with message = error

## Game Mechanics

### Road Placement Rules

✅ **Valid Placements:**
- First road: anywhere on the grid
- Subsequent roads: must touch an existing road (4-directional)

❌ **Invalid Placements:**
- On top of existing roads
- On top of buildings
- Isolated from the road network
- When out of roads

### Traffic System

- Trips are generated every 10 seconds
- Cars dispatch from houses to fulfill trips (if available and path exists)
- Cars follow the shortest path through your road network using A* pathfinding
- Trips expire after 60 seconds if unassigned (yellow pulsing indicator after 5 seconds)
- Delivered cars increment your score

## Development

### Setup

```bash
npm install
npm run dev
```

The game runs at `http://localhost:3000` (or next available port)

### Build

```bash
npm run build
```

### Project Structure

```
src/
├── config/          # Game configuration and constants
├── entities/        # Game objects (Road, Building, House, Destination, Car, Trip)
├── scenes/          # Phaser scenes (PreloadScene, GameScene)
├── systems/         # Core game systems
│   ├── GridSystem.ts          # Grid coordinate management
│   ├── RoadSystem.ts          # Road placement & connectivity
│   ├── BuildingSystem.ts     # Building spawning & trip management
│   ├── PathfindingSystem.ts  # A* pathfinding
│   ├── TrafficSystem.ts      # Car movement & dispatch
│   └── ResourceSystem.ts     # Road resource management
├── types/           # TypeScript type definitions
└── utils/           # Utility classes (PriorityQueue, RoadRenderer)
```

## Technical Details

- **Engine**: Phaser 3.90
- **Language**: TypeScript 5.9
- **Build Tool**: Vite 7.3
- **Grid Size**: 20×15 cells (64px per cell)
- **Pathfinding**: A* algorithm with Manhattan distance heuristic
- **Starting Resources**: 25 roads
- **Road Grants**: +5 roads every 30 seconds
- **Progressive Spawning**: New house every 15 seconds (max 12)

## Key Systems

### Connectivity Validation

The core mechanic is enforced by checking if a new road placement has at least one adjacent road (except for the first road):

```typescript
// First road can go anywhere
if (roadCount === 0) return true;

// Check 4-directional neighbors
const hasAdjacentRoad = neighbors.some(n => roadSystem.hasRoad(n));
```

### A* Pathfinding

Cars use A* pathfinding to navigate through the road network:
- Heuristic: Manhattan distance
- Only traverses cells with roads
- Returns null if no path exists (buildings not connected)

### Traffic Flow

- Trips generated every 10 seconds
- Cars dispatch from available houses to fulfill trips
- Movement: Smooth interpolation between waypoints (100 px/s)
- Lane system: Cars use lanes on roads, slowdowns at intersections
- Collision: None (cars pass through each other in lanes)
- Removal: Automatic when reaching destination

### Advanced Features

**Implemented:**
- ✅ Progressive building spawning (new houses every 15 seconds, max 12)
- ✅ Auto-spawn destinations (2nd destination when 3+ houses of same color)
- ✅ Road grants (+5 roads every 30 seconds)
- ✅ Score tracking (deliveries counter in UI)
- ✅ Lane system with intersection slowdowns
- ✅ Trip expiration (60 second timeout with visual feedback)
- ✅ Drag-to-paint road placement
- ✅ Right-click to erase roads

**Planned Enhancements:**
- Win/lose conditions (constants defined but not active)
- Menu scene
- Sound effects
- Music
- Additional visual polish

## Credits

Inspired by Mini Motorways by Dinosaur Polo Club.
Built with Claude Code.
