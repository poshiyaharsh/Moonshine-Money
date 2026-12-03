# Moonshine & Money — Harlow Bay

A 1920s Prohibition-era first-person open-world bootlegging simulation built in **TypeScript + Three.js + Vite** with no external game engine or 3D model dependencies.

## Running & Testing

```bash
npm install
npm run dev      # Start Vite dev server
npm run build    # Type-check + production bundle
npm test         # Run Vitest unit tests
```

## Test Controls

- **Click Canvas**: Lock pointer for mouse look
- **WASD / Shift**: Walk / Sprint
- **M**: Toggle top-down district minimap
- **T**: Advance in-game time by +2 hours
- **R**: Toggle rain particles
- **G**: Toggle heavy fog
- **F1**: Toggle debug HUD, collider wireframes, and local NavGrid overlay

## World Architecture (`src/world/`)

- `MapGenerator.ts` — Builds the 600 × 600 city from `src/data/map.json` into 50 × 50 streamable chunks
- `District.ts` — District bounds, styling rules, and police patrol routes
- `Terrain.ts` — Ground biomes, farmland hills, animated river/bay, bridges, piers, and railway
- `RoadNetwork.ts` — Paved grid roads, sidewalks, crosswalks, dirt roads, and lamp spacing
- `Building.ts` — Procedural buildings (`flat`, `gabled`, `art_deco`) with GLTF swap hooks
- `Props.ts` — `InstancedMesh` props (lamps, barrels, crates, Model T cars, hay bales, trees) + moving train
- `DayNight.ts` — 24-hour lighting cycle (`1 real min = 1 in-game hour`) + rain/fog weather hooks
- `NavGrid.ts` — 1-unit walkable grid + `findPath(start, end)` A* pathfinder
- `Colliders.ts` — Spatial hash AABB grid + player capsule collision resolution
- `MiniMap.ts` — Top-down canvas minimap with districts, POIs, and player arrow

---

## Modding Guide: Extending `src/data/map.json`

### 1. Adding a New District
Add a new entry to the `"districts"` array in `src/data/map.json`:

```json
{
  "id": "industrial_yard",
  "name": "Ironworks Yard",
  "minimapColor": "#6d584f",
  "bounds": { "minX": -300, "maxX": -150, "minZ": 142, "maxZ": 240 },
  "style": {
    "groundColor": "#3d3935",
    "minFloors": 1,
    "maxFloors": 3,
    "roofTypes": ["flat", "gabled"],
    "facadeColors": ["#5a463d", "#4c4a48"],
    "propDensity": 0.8
  },
  "policePatrol": [
    [{ "x": -270, "z": 170 }, { "x": -170, "z": 170 }]
  ]
}
```
*(If introducing a brand-new `id`, also add it to the `DistrictId` union in `src/world/types.ts`.)*

### 2. Adding a New Building Type or Lot
Add a lot to `"buildingLots"` in `src/data/map.json`:

```json
{
  "id": "lot_custom_jazz",
  "district": "downtown",
  "x": 25,
  "z": 15,
  "width": 22,
  "depth": 18,
  "floors": 4,
  "roofType": "art_deco",
  "facadeColor": "#8c4a38",
  "doorSide": "south"
}
```
To swap any procedural lot for a custom GLTF model later, call:
```ts
mapGen.buildingGenerator.registerModelHook('lot_custom_jazz', (lot) => myLoadedGltfScene);
```

### 3. Adding a New POI
Add an entry to `"pois"` in `src/data/map.json`:

```json
{
  "id": "poi_new_speakeasy",
  "name": "The Copper Lantern",
  "type": "speakeasy",
  "position": { "x": 25, "y": 0, "z": 26 },
  "rotationY": 0,
  "district": "downtown",
  "interactable": true
}
```
Supported `"type"` values: `home_cellar`, `farm_still`, `warehouse`, `speakeasy`, `front_business`, `police_station`, `supplier`, `dead_drop`, `rival_hideout`, `checkpoint`.
