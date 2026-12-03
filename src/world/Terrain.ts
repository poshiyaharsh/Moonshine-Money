import * as THREE from 'three';
import { District, findDistrictAt } from './District';
import type { MapConfig } from './types';

export interface TerrainBuildResult {
  group: THREE.Group;
  updateWater: (timeSeconds: number) => void;
  getHeightAt: (x: number, z: number) => number;
}

/**
 * Computes terrain elevation at world (x, z), adding gentle rolling hills in farmland
 * and carving shallow channels for the river, creek, and southern bay.
 */
export function computeTerrainHeight(
  config: MapConfig,
  districts: readonly District[],
  x: number,
  z: number
): number {
  const halfRiver = config.river.width * 0.5;
  if (Math.abs(z - config.river.zCenter) < halfRiver) {
    return -1.8;
  }
  if (z > 255) {
    return -2.0;
  }

  const district = findDistrictAt(districts, x, z);
  if (district?.id === 'farmland') {
    const hill =
      Math.sin(x * 0.035) * Math.cos(z * 0.035) * 1.4 +
      Math.sin((x + z) * 0.02) * 0.6;
    return Math.max(0, hill * 0.5);
  }

  return 0;
}

/**
 * Builds the 600x600 ground, river, southern harbor bay, farmland creek, bridges, piers, and railway.
 */
export function buildTerrain(
  config: MapConfig,
  districts: readonly District[]
): TerrainBuildResult {
  const group = new THREE.Group();
  group.name = 'HarlowBayTerrain';

  // 1. Subdivided 600x600 ground plane with per-vertex district colors & elevation
  const segments = 120;
  const groundGeo = new THREE.PlaneGeometry(config.size, config.size, segments, segments);
  groundGeo.rotateX(-Math.PI / 2);

  const posAttr = groundGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = computeTerrainHeight(config, districts, vx, vz);
    posAttr.setY(i, vy);

    const district = findDistrictAt(districts, vx, vz);
    tmpColor.set(district?.style.groundColor ?? '#444444');
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  groundGeo.computeVertexNormals();

  const groundMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.02
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // 2. River water plane + Harbor Bay water plane with gentle wave animation
  const waterMat = new THREE.MeshStandardMaterial({
    color: config.river.waterColor,
    roughness: 0.25,
    metalness: 0.35,
    transparent: true,
    opacity: 0.88
  });

  const riverGeo = new THREE.PlaneGeometry(config.size, config.river.width + 6, 48, 4);
  riverGeo.rotateX(-Math.PI / 2);
  const riverMesh = new THREE.Mesh(riverGeo, waterMat);
  riverMesh.position.set(0, -0.45, config.river.zCenter);
  riverMesh.receiveShadow = true;
  group.add(riverMesh);

  const bayGeo = new THREE.PlaneGeometry(config.size, 52, 48, 8);
  bayGeo.rotateX(-Math.PI / 2);
  const bayMesh = new THREE.Mesh(bayGeo, waterMat);
  bayMesh.position.set(0, -0.45, 276);
  bayMesh.receiveShadow = true;
  group.add(bayMesh);

  // 3. Farmland creek ribbon
  const creekPts = config.river.creek.points;
  for (let i = 0; i < creekPts.length - 1; i++) {
    const a = creekPts[i];
    const b = creekPts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const segGeo = new THREE.PlaneGeometry(config.river.creek.width, len + 2);
    segGeo.rotateX(-Math.PI / 2);
    const seg = new THREE.Mesh(segGeo, waterMat);
    seg.position.set((a.x + b.x) * 0.5, 0.08, (a.z + b.z) * 0.5);
    seg.rotation.y = Math.atan2(dx, dz);
    group.add(seg);
  }

  // 4. Bridges (2 steel river bridges + 1 wooden farmland creek bridge)
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x4b5259, roughness: 0.6, metalness: 0.5 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x524c45, roughness: 0.9 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4728, roughness: 0.88 });

  for (const b of config.river.bridges) {
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(b.x, 0.35, b.z);
    bridgeGroup.rotation.y = b.rotationY;

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(b.width, 0.45, b.length),
      b.material === 'wood' ? woodMat : deckMat
    );
    deck.castShadow = true;
    deck.receiveShadow = true;
    bridgeGroup.add(deck);

    const railMat = b.material === 'wood' ? woodMat : steelMat;
    const railH = b.material === 'wood' ? 0.9 : 1.4;
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, railH, b.length),
        railMat
      );
      rail.position.set(side * (b.width * 0.5 - 0.25), railH * 0.5 + 0.15, 0);
      rail.castShadow = true;
      bridgeGroup.add(rail);
    }

    group.add(bridgeGroup);
  }

  // 5. Harbor wooden piers extending into the southern bay
  for (const pierX of [-180, -60, 60, 180]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(10, 0.6, 36), woodMat);
    pier.position.set(pierX, 0.2, 268);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);
  }

  // 6. Railway line (ballast bed + dual steel rails + wooden ties)
  const railPts = config.railway.points;
  if (railPts.length >= 2) {
    const start = railPts[0];
    const end = railPts[railPts.length - 1];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);

    const railGroup = new THREE.Group();
    railGroup.position.set((start.x + end.x) * 0.5, 0.06, (start.z + end.z) * 0.5);
    railGroup.rotation.y = angle;

    const ballast = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.14, len),
      new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.95 })
    );
    ballast.receiveShadow = true;
    railGroup.add(ballast);

    const railBarMat = new THREE.MeshStandardMaterial({ color: 0x6f757a, metalness: 0.7, roughness: 0.4 });
    for (const offset of [-0.9, 0.9]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, len), railBarMat);
      bar.position.set(offset, 0.12, 0);
      railGroup.add(bar);
    }

    const tieGeo = new THREE.BoxGeometry(2.6, 0.08, 0.32);
    const tieCount = Math.floor(len / 2.2);
    const tieInst = new THREE.InstancedMesh(tieGeo, woodMat, tieCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tieCount; i++) {
      dummy.position.set(0, 0.08, -len * 0.5 + i * 2.2);
      dummy.updateMatrix();
      tieInst.setMatrixAt(i, dummy.matrix);
    }
    tieInst.instanceMatrix.needsUpdate = true;
    railGroup.add(tieInst);

    group.add(railGroup);
  }

  const riverBaseY = riverGeo.attributes.position as THREE.BufferAttribute;
  const updateWater = (timeSeconds: number) => {
    for (let i = 0; i < riverBaseY.count; i++) {
      const rx = riverBaseY.getX(i);
      const rz = riverBaseY.getZ(i);
      riverBaseY.setY(i, Math.sin(rx * 0.12 + timeSeconds * 1.6) * 0.08 + Math.cos(rz * 0.3 + timeSeconds) * 0.04);
    }
    riverBaseY.needsUpdate = true;
    bayMesh.position.y = -0.45 + Math.sin(timeSeconds * 1.1) * 0.06;
  };

  return {
    group,
    updateWater,
    getHeightAt: (x, z) => computeTerrainHeight(config, districts, x, z)
  };
}
