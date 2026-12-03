import * as THREE from 'three';
import type { MapConfig, RoadSegmentConfig, Vec2 } from './types';

export interface RoadBuildResult {
  group: THREE.Group;
  lampPositions: Vec2[];
  roadBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; isSidewalk: boolean }>;
}

/**
 * Builds paved city roads, sidewalks, crosswalks, curved countryside dirt roads,
 * and computes street lamp coordinates every `lampSpacing` units.
 */
export function buildRoadNetwork(config: MapConfig): RoadBuildResult {
  const group = new THREE.Group();
  group.name = 'HarlowBayRoads';

  const pavedMat = new THREE.MeshStandardMaterial({ color: 0x262629, roughness: 0.92 });
  const dirtMat = new THREE.MeshStandardMaterial({ color: 0x6e543a, roughness: 0.96 });
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x69655e, roughness: 0.9 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd9cfb8, roughness: 0.85 });

  const lampPositions: Vec2[] = [];
  const roadBoxes: RoadBuildResult['roadBoxes'] = [];

  for (const road of config.roads) {
    buildRoadSegment(
      road,
      config.lampSpacing,
      group,
      road.kind === 'paved' ? pavedMat : dirtMat,
      sidewalkMat,
      stripeMat,
      lampPositions,
      roadBoxes
    );
  }

  return { group, lampPositions, roadBoxes };
}

function buildRoadSegment(
  road: RoadSegmentConfig,
  lampSpacing: number,
  parent: THREE.Group,
  roadMat: THREE.Material,
  sidewalkMat: THREE.Material,
  stripeMat: THREE.Material,
  lampPositions: Vec2[],
  roadBoxes: RoadBuildResult['roadBoxes']
): void {
  for (let i = 0; i < road.points.length - 1; i++) {
    const a = road.points[i];
    const b = road.points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.1) continue;

    const midX = (a.x + b.x) * 0.5;
    const midZ = (a.z + b.z) * 0.5;
    const angle = Math.atan2(dx, dz);

    const segGroup = new THREE.Group();
    segGroup.position.set(midX, 0.03, midZ);
    segGroup.rotation.y = angle;

    const surface = new THREE.Mesh(
      new THREE.BoxGeometry(road.width, 0.06, len + road.width * 0.5),
      roadMat
    );
    surface.receiveShadow = true;
    segGroup.add(surface);

    // Record axis-aligned walkable bounds for NavGrid (Step 5)
    const halfW = road.width * 0.5 + (road.hasSidewalks ? 2.5 : 0);
    roadBoxes.push({
      minX: Math.min(a.x, b.x) - halfW,
      maxX: Math.max(a.x, b.x) + halfW,
      minZ: Math.min(a.z, b.z) - halfW,
      maxZ: Math.max(a.z, b.z) + halfW,
      isSidewalk: road.hasSidewalks
    });

    if (road.hasSidewalks) {
      const swWidth = 2.4;
      for (const side of [-1, 1]) {
        const sw = new THREE.Mesh(
          new THREE.BoxGeometry(swWidth, 0.16, len),
          sidewalkMat
        );
        sw.position.set(side * (road.width * 0.5 + swWidth * 0.5), 0.05, 0);
        sw.receiveShadow = true;
        segGroup.add(sw);
      }

      // Street lamp coordinates along the right sidewalk every `lampSpacing` units
      const dirX = dx / len;
      const dirZ = dz / len;
      const perpX = -dirZ;
      const perpZ = dirX;
      const offset = road.width * 0.5 + 1.1;

      for (let d = lampSpacing * 0.5; d < len; d += lampSpacing) {
        const px = a.x + dirX * d + perpX * offset;
        const pz = a.z + dirZ * d + perpZ * offset;
        lampPositions.push({ x: px, z: pz });
      }
    }

    if (road.hasCrosswalks && len > 24) {
      for (const endOffset of [-len * 0.5 + 6, len * 0.5 - 6]) {
        for (let s = -road.width * 0.35; s <= road.width * 0.35; s += 1.6) {
          const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.07, 2.8), stripeMat);
          stripe.position.set(s, 0.01, endOffset);
          segGroup.add(stripe);
        }
      }
    }

    parent.add(segGroup);
  }
}
