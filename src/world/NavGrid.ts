import * as THREE from 'three';
import type { District } from './District';
import type { AABB, DistrictId, MapConfig, Vec2 } from './types';

/**
 * 2D 1-unit walkable navigation grid with A* pathfinding and police patrol route helpers.
 */
export class NavGrid {
  public readonly size: number;
  public readonly halfSize: number;
  private readonly grid: Uint8Array; // 1 = walkable, 0 = blocked

  /**
   * Builds a 1-unit resolution walkable grid from river, bridges, roads, and building footprints.
   */
  constructor(
    config: MapConfig,
    private readonly districts: readonly District[],
    buildingColliders: readonly AABB[]
  ) {
    this.size = config.size;
    this.halfSize = config.size * 0.5;
    this.grid = new Uint8Array(this.size * this.size);

    // Default walkable on dry land, blocked in river & southern bay
    const halfRiver = config.river.width * 0.5;
    for (let gz = 0; gz < this.size; gz++) {
      const wz = gz - this.halfSize + 0.5;
      const inWater = Math.abs(wz - config.river.zCenter) < halfRiver || wz > 255;
      const rowOffset = gz * this.size;
      for (let gx = 0; gx < this.size; gx++) {
        this.grid[rowOffset + gx] = inWater ? 0 : 1;
      }
    }

    // Carve bridges back as walkable
    for (const b of config.river.bridges) {
      const cos = Math.abs(Math.cos(b.rotationY));
      const sin = Math.abs(Math.sin(b.rotationY));
      const halfW = (b.width * cos + b.length * sin) * 0.5;
      const halfL = (b.width * sin + b.length * cos) * 0.5;
      this.fillRect(b.x - halfW, b.x + halfW, b.z - halfL, b.z + halfL, 1);
    }

    // Block building footprints
    for (const box of buildingColliders) {
      this.fillRect(box.minX - 0.5, box.maxX + 0.5, box.minZ - 0.5, box.maxZ + 0.5, 0);
    }
  }

  /**
   * Checks if world coordinate (x, z) is walkable.
   */
  isWalkable(x: number, z: number): boolean {
    const gx = Math.floor(x + this.halfSize);
    const gz = Math.floor(z + this.halfSize);
    if (gx < 0 || gx >= this.size || gz < 0 || gz >= this.size) return false;
    return this.grid[gz * this.size + gx] === 1;
  }

  /**
   * Returns police patrol routes configured for a specific district.
   */
  getPatrolRoutes(districtId: DistrictId): Vec2[][] {
    const d = this.districts.find((dist) => dist.id === districtId);
    return d ? d.policePatrol : [];
  }

  /**
   * Computes an A* path of world-space waypoints from `start` to `end`.
   */
  findPath(start: Vec2, end: Vec2, maxIterations = 25000): Vec2[] {
    const sx = THREE.MathUtils.clamp(Math.floor(start.x + this.halfSize), 0, this.size - 1);
    const sz = THREE.MathUtils.clamp(Math.floor(start.z + this.halfSize), 0, this.size - 1);
    const ex = THREE.MathUtils.clamp(Math.floor(end.x + this.halfSize), 0, this.size - 1);
    const ez = THREE.MathUtils.clamp(Math.floor(end.z + this.halfSize), 0, this.size - 1);

    const startIdx = sz * this.size + sx;
    const endIdx = ez * this.size + ex;
    if (this.grid[endIdx] === 0) return [];
    if (startIdx === endIdx) return [{ x: end.x, z: end.z }];

    const total = this.size * this.size;
    const gScore = new Float32Array(total).fill(Infinity);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);

    gScore[startIdx] = 0;
    const openHeap: Array<{ idx: number; f: number }> = [
      { idx: startIdx, f: Math.hypot(ex - sx, ez - sz) }
    ];

    const dirs = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [-1, 1, 1.414],
      [1, -1, 1.414],
      [-1, -1, 1.414]
    ];

    let iterations = 0;
    while (openHeap.length > 0 && iterations < maxIterations) {
      iterations++;
      const current = popMin(openHeap);
      const cIdx = current.idx;

      if (cIdx === endIdx) {
        return this.reconstructPath(cameFrom, endIdx);
      }
      if (closed[cIdx]) continue;
      closed[cIdx] = 1;

      const cx = cIdx % this.size;
      const cz = Math.floor(cIdx / this.size);

      for (const [dx, dz, cost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nx >= this.size || nz < 0 || nz >= this.size) continue;
        const nIdx = nz * this.size + nx;
        if (closed[nIdx] || this.grid[nIdx] === 0) continue;

        const tentativeG = gScore[cIdx] + cost;
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = cIdx;
          gScore[nIdx] = tentativeG;
          const h = Math.hypot(ex - nx, ez - nz);
          pushMin(openHeap, { idx: nIdx, f: tentativeG + h });
        }
      }
    }

    return [];
  }

  /**
   * Builds a local 3D debug overlay mesh showing walkable (green) vs blocked (red) cells near (px, pz).
   */
  buildLocalDebugMesh(px: number, pz: number, radius = 18): THREE.Points {
    const positions: number[] = [];
    const colors: number[] = [];
    const startX = Math.floor(px) - radius;
    const endX = Math.floor(px) + radius;
    const startZ = Math.floor(pz) - radius;
    const endZ = Math.floor(pz) + radius;

    for (let z = startZ; z <= endZ; z += 2) {
      for (let x = startX; x <= endX; x += 2) {
        positions.push(x + 0.5, 0.25, z + 0.5);
        if (this.isWalkable(x, z)) {
          colors.push(0.25, 0.85, 0.35);
        } else {
          colors.push(0.9, 0.22, 0.22);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({ size: 0.45, vertexColors: true });
    return new THREE.Points(geo, mat);
  }

  private fillRect(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    value: number
  ): void {
    const x0 = THREE.MathUtils.clamp(Math.floor(minX + this.halfSize), 0, this.size - 1);
    const x1 = THREE.MathUtils.clamp(Math.floor(maxX + this.halfSize), 0, this.size - 1);
    const z0 = THREE.MathUtils.clamp(Math.floor(minZ + this.halfSize), 0, this.size - 1);
    const z1 = THREE.MathUtils.clamp(Math.floor(maxZ + this.halfSize), 0, this.size - 1);

    for (let gz = z0; gz <= z1; gz++) {
      const row = gz * this.size;
      for (let gx = x0; gx <= x1; gx++) {
        this.grid[row + gx] = value;
      }
    }
  }

  private reconstructPath(cameFrom: Int32Array, endIdx: number): Vec2[] {
    const path: Vec2[] = [];
    let cur = endIdx;
    while (cur !== -1) {
      const gx = cur % this.size;
      const gz = Math.floor(cur / this.size);
      path.push({
        x: gx - this.halfSize + 0.5,
        z: gz - this.halfSize + 0.5
      });
      cur = cameFrom[cur];
    }
    path.reverse();
    return path;
  }
}

function pushMin(heap: Array<{ idx: number; f: number }>, node: { idx: number; f: number }): void {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p].f <= heap[i].f) break;
    const tmp = heap[p];
    heap[p] = heap[i];
    heap[i] = tmp;
    i = p;
  }
}

function popMin(heap: Array<{ idx: number; f: number }>): { idx: number; f: number } {
  const top = heap[0];
  const last = heap.pop()!;
  if (heap.length > 0) {
    heap[0] = last;
    let i = 0;
    const len = heap.length;
    while (true) {
      let smallest = i;
      const l = i * 2 + 1;
      const r = i * 2 + 2;
      if (l < len && heap[l].f < heap[smallest].f) smallest = l;
      if (r < len && heap[r].f < heap[smallest].f) smallest = r;
      if (smallest === i) break;
      const tmp = heap[i];
      heap[i] = heap[smallest];
      heap[smallest] = tmp;
      i = smallest;
    }
  }
  return top;
}
