import * as THREE from 'three';
import type { ProceduralTextureSet } from './ProceduralTextures';
import type { MapConfig, RoadSegmentConfig, Vec2 } from './types';

export interface RoadBuildResult {
  group: THREE.Group;
  lampPositions: Vec2[];
  roadBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; isSidewalk: boolean }>;
  pavedMaterial: THREE.MeshStandardMaterial;
}

/**
 * Builds paved city roads, raised curbs, sidewalks, manholes, puddles, crosswalks,
 * curved dirt roads, and dual-side street lamp coordinates (150+ lamps).
 */
export function buildRoadNetwork(
  config: MapConfig,
  textures?: ProceduralTextureSet
): RoadBuildResult {
  const group = new THREE.Group();
  group.name = 'HarlowBayRoads';

  const pavedMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures?.asphalt.map ?? null,
    bumpMap: textures?.asphalt.bumpMap ?? null,
    bumpScale: textures ? 0.06 : 0,
    roughness: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const dirtMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures?.dirt.map ?? null,
    bumpMap: textures?.dirt.bumpMap ?? null,
    bumpScale: textures ? 0.1 : 0,
    roughness: 0.96,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0x9b958b,
    map: textures?.sidewalk.map ?? null,
    bumpMap: textures?.sidewalk.bumpMap ?? null,
    bumpScale: textures ? 0.05 : 0,
    roughness: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x56524c, roughness: 0.85 });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xd9cfb8,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4
  });

  const lampPositions: Vec2[] = [];
  const roadBoxes: RoadBuildResult['roadBoxes'] = [];
  const crosswalkMatrices: THREE.Matrix4[] = [];
  const manholeMatrices: THREE.Matrix4[] = [];
  const puddleMatrices: THREE.Matrix4[] = [];

  for (const road of config.roads) {
    buildRoadSegment(
      road,
      Math.min(config.lampSpacing, 18),
      group,
      road.kind === 'paved' ? pavedMat : dirtMat,
      sidewalkMat,
      curbMat,
      lampPositions,
      roadBoxes,
      crosswalkMatrices,
      manholeMatrices,
      puddleMatrices
    );
  }

  if (crosswalkMatrices.length > 0) {
    const stripeGeo = new THREE.BoxGeometry(0.7, 0.07, 2.8);
    const crosswalkInst = new THREE.InstancedMesh(stripeGeo, stripeMat, crosswalkMatrices.length);
    for (let i = 0; i < crosswalkMatrices.length; i++) {
      crosswalkInst.setMatrixAt(i, crosswalkMatrices[i]);
    }
    crosswalkInst.instanceMatrix.needsUpdate = true;
    crosswalkInst.computeBoundingSphere();
    crosswalkInst.frustumCulled = false;
    group.add(crosswalkInst);
  }

  if (manholeMatrices.length > 0) {
    const manholeGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.04, 10);
    const manholeMat = new THREE.MeshStandardMaterial({ color: 0x2b2d30, metalness: 0.7, roughness: 0.5 });
    const manholeInst = new THREE.InstancedMesh(manholeGeo, manholeMat, manholeMatrices.length);
    for (let i = 0; i < manholeMatrices.length; i++) {
      manholeInst.setMatrixAt(i, manholeMatrices[i]);
    }
    manholeInst.instanceMatrix.needsUpdate = true;
    manholeInst.computeBoundingSphere();
    manholeInst.frustumCulled = false;
    group.add(manholeInst);
  }

  if (puddleMatrices.length > 0) {
    const puddleGeo = new THREE.CircleGeometry(1.1, 10);
    puddleGeo.rotateX(-Math.PI / 2);
    const puddleMat = new THREE.MeshStandardMaterial({
      color: 0x2a3a48,
      roughness: 0.08,
      metalness: 0.65,
      transparent: true,
      opacity: 0.6
    });
    const puddleInst = new THREE.InstancedMesh(puddleGeo, puddleMat, puddleMatrices.length);
    for (let i = 0; i < puddleMatrices.length; i++) {
      puddleInst.setMatrixAt(i, puddleMatrices[i]);
    }
    puddleInst.instanceMatrix.needsUpdate = true;
    puddleInst.computeBoundingSphere();
    puddleInst.frustumCulled = false;
    group.add(puddleInst);
  }

  return { group, lampPositions, roadBoxes, pavedMaterial: pavedMat };
}

function buildRoadSegment(
  road: RoadSegmentConfig,
  lampSpacing: number,
  parent: THREE.Group,
  roadMat: THREE.Material,
  sidewalkMat: THREE.Material,
  curbMat: THREE.Material,
  lampPositions: Vec2[],
  roadBoxes: RoadBuildResult['roadBoxes'],
  crosswalkMatrices: THREE.Matrix4[],
  manholeMatrices: THREE.Matrix4[],
  puddleMatrices: THREE.Matrix4[]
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
    segGroup.position.set(midX, road.kind === 'dirt' ? 0.35 : 0.06, midZ);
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
          new THREE.BoxGeometry(swWidth, 0.18, len),
          sidewalkMat
        );
        sw.position.set(side * (road.width * 0.5 + swWidth * 0.5), 0.06, 0);
        sw.receiveShadow = true;
        segGroup.add(sw);

        // Raised curb edge
        const curb = new THREE.Mesh(
          new THREE.BoxGeometry(0.24, 0.22, len),
          curbMat
        );
        curb.position.set(side * (road.width * 0.5 + 0.12), 0.08, 0);
        segGroup.add(curb);
      }

      // Street lamps on both sidewalks (alternating sides every lampSpacing -> 150+ lamps)
      const dirX = dx / len;
      const dirZ = dz / len;
      const perpX = -dirZ;
      const perpZ = dirX;
      const offset = road.width * 0.5 + 1.0;

      const dummy = new THREE.Object3D();
      let idx = 0;
      for (let d = lampSpacing * 0.5; d < len; d += lampSpacing) {
        const sideSign = idx % 2 === 0 ? 1 : -1;
        const px = a.x + dirX * d + perpX * offset * sideSign;
        const pz = a.z + dirZ * d + perpZ * offset * sideSign;
        lampPositions.push({ x: px, z: pz });

        if (idx % 2 === 0) {
          dummy.position.set(a.x + dirX * d, 0.07, a.z + dirZ * d);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          manholeMatrices.push(dummy.matrix.clone());
        } else if (idx % 3 === 0) {
          dummy.position.set(
            a.x + dirX * d + perpX * (road.width * 0.25),
            0.07,
            a.z + dirZ * d + perpZ * (road.width * 0.25)
          );
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          puddleMatrices.push(dummy.matrix.clone());
        }
        idx++;
      }
    }

    if (road.hasCrosswalks && len > 24) {
      const dummy = new THREE.Object3D();
      for (const endOffset of [-len * 0.5 + 6, len * 0.5 - 6]) {
        for (let s = -road.width * 0.35; s <= road.width * 0.35; s += 1.6) {
          dummy.position.set(
            midX + Math.cos(angle) * s + Math.sin(angle) * endOffset,
            0.04,
            midZ - Math.sin(angle) * s + Math.cos(angle) * endOffset
          );
          dummy.rotation.set(0, angle, 0);
          dummy.updateMatrix();
          crosswalkMatrices.push(dummy.matrix.clone());
        }
      }
    }

    parent.add(segGroup);
  }
}
