import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { SpatialColliderGrid } from '../src/world/Colliders';
import { District } from '../src/world/District';
import { NavGrid } from '../src/world/NavGrid';
import { PolicePatrolManager } from '../src/world/PolicePatrol';
import type { MapConfig } from '../src/world/types';

describe('Harlow Bay Navigation & Colliders', () => {
  const config = mapJson as MapConfig;
  const districts = config.districts.map((d) => new District(d));

  it('finds an A* path across a river bridge and avoids buildings', () => {
    const buildingBoxes = config.buildingLots.map((lot) => ({
      id: lot.id,
      minX: lot.x - lot.width * 0.5,
      maxX: lot.x + lot.width * 0.5,
      minY: 0,
      maxY: 10,
      minZ: lot.z - lot.depth * 0.5,
      maxZ: lot.z + lot.depth * 0.5
    }));

    const nav = new NavGrid(config, districts, buildingBoxes);
    // Start in Downtown (-70, 90), end in Harbor (-70, 175) across the west bridge
    const path = nav.findPath({ x: -70, z: 90 }, { x: -70, z: 175 });
    expect(path.length).toBeGreaterThan(20);
    expect(nav.isWalkable(-70, 130)).toBe(true);  // West bridge
    expect(nav.isWalkable(0, 130)).toBe(false);   // Open river
  });

  it('pushes a player capsule out of an overlapping AABB collider', () => {
    const grid = new SpatialColliderGrid([
      { id: 'wall', minX: 0, maxX: 4, minY: 0, maxY: 5, minZ: 0, maxZ: 4 }
    ]);
    const pos = { x: -0.2, y: 1.8, z: 2.0 };
    const hit = grid.resolveCapsule(pos, 0.5, 1.8);
    expect(hit).toBe(true);
    expect(pos.x).toBeLessThanOrEqual(-0.49);
  });

  it('builds closed NavGrid patrol loops for Downtown and Rich districts', () => {
    const nav = new NavGrid(config, districts, []);
    const patrols = new PolicePatrolManager(nav, ['downtown', 'rich_district'], () => 0);

    expect(patrols.agents.length).toBe(2);
    expect(patrols.agents[0].districtId).toBe('downtown');
    expect(patrols.agents[1].districtId).toBe('rich_district');
    expect(patrols.agents[0].loop.length).toBeGreaterThan(10);

    const startX = patrols.agents[0].position.x;
    const startZ = patrols.agents[0].position.z;
    patrols.update(1.0);
    expect(
      Math.hypot(patrols.agents[0].position.x - startX, patrols.agents[0].position.z - startZ)
    ).toBeGreaterThan(0.5);
  });
});
