import * as THREE from 'three';
import type { AABB } from './types';

/**
 * Spatial hash grid of AABB colliders for fast player capsule collision queries.
 */
export class SpatialColliderGrid {
  private readonly cells = new Map<string, AABB[]>();
  private readonly allBoxes: AABB[] = [];

  /**
   * Creates a spatial hash grid with the given cell size (in world units).
   */
  constructor(
    boxes: readonly AABB[],
    private readonly cellSize = 16
  ) {
    for (const box of boxes) {
      this.insert(box);
    }
  }

  /**
   * Inserts an AABB collider into all overlapping spatial hash cells.
   */
  insert(box: AABB): void {
    this.allBoxes.push(box);
    const minCx = Math.floor(box.minX / this.cellSize);
    const maxCx = Math.floor(box.maxX / this.cellSize);
    const minCz = Math.floor(box.minZ / this.cellSize);
    const maxCz = Math.floor(box.maxZ / this.cellSize);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = `${cx},${cz}`;
        let list = this.cells.get(key);
        if (!list) {
          list = [];
          this.cells.set(key, list);
        }
        list.push(box);
      }
    }
  }

  /**
   * Returns unique AABB colliders near world (x, z) within `radius`.
   */
  queryNearby(x: number, z: number, radius: number): AABB[] {
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCz = Math.floor((z - radius) / this.cellSize);
    const maxCz = Math.floor((z + radius) / this.cellSize);

    const seen = new Set<string>();
    const results: AABB[] = [];

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const list = this.cells.get(`${cx},${cz}`);
        if (!list) continue;
        for (const box of list) {
          if (!seen.has(box.id)) {
            seen.add(box.id);
            results.push(box);
          }
        }
      }
    }
    return results;
  }

  /**
   * Tests a vertical player capsule (eye/center position, radius, height) against nearby AABBs
   * and resolves horizontal overlap in-place. Returns true if a collision occurred.
   */
  resolveCapsule(
    position: { x: number; y: number; z: number },
    radius: number,
    height: number
  ): boolean {
    const nearby = this.queryNearby(position.x, position.z, radius + 2);
    const capsuleMinY = position.y - height;
    const capsuleMaxY = position.y + 0.2;
    let hit = false;

    for (const box of nearby) {
      if (capsuleMaxY <= box.minY || capsuleMinY >= box.maxY) continue;

      const closestX = Math.max(box.minX, Math.min(position.x, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(position.z, box.maxZ));

      const dx = position.x - closestX;
      const dz = position.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          position.x += (dx / dist) * push;
          position.z += (dz / dist) * push;
        } else {
          // Center inside box: push out along shallowest axis
          const penLeft = Math.abs(position.x - box.minX);
          const penRight = Math.abs(box.maxX - position.x);
          const penTop = Math.abs(position.z - box.minZ);
          const penBottom = Math.abs(box.maxZ - position.z);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) position.x = box.minX - radius;
          else if (minPen === penRight) position.x = box.maxX + radius;
          else if (minPen === penTop) position.z = box.minZ - radius;
          else position.z = box.maxZ + radius;
        }
      }
    }

    return hit;
  }

  /**
   * Creates wireframe debug boxes for all registered AABB colliders.
   */
  createDebugWireframes(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'ColliderDebugWireframes';
    const mat = new THREE.LineBasicMaterial({ color: 0xff5533 });

    for (const box of this.allBoxes) {
      const w = box.maxX - box.minX;
      const h = box.maxY - box.minY;
      const d = box.maxZ - box.minZ;
      const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
      const lines = new THREE.LineSegments(geo, mat);
      lines.position.set(
        (box.minX + box.maxX) * 0.5,
        (box.minY + box.maxY) * 0.5,
        (box.minZ + box.maxZ) * 0.5
      );
      group.add(lines);
    }

    return group;
  }
}
