import * as THREE from 'three';
import type { District } from './District';
import type { SeededRandom } from './Random';
import type { AABB, MapConfig, Vec2 } from './types';

export interface PropsBuildResult {
  group: THREE.Group;
  propColliders: AABB[];
  lampBulbMaterial: THREE.MeshStandardMaterial;
  updateTrain: (dt: number) => void;
}

interface Placement {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
}

function overlapsAny(x: number, z: number, pad: number, boxes: readonly AABB[]): boolean {
  for (const b of boxes) {
    if (
      x >= b.minX - pad &&
      x <= b.maxX + pad &&
      z >= b.minZ - pad &&
      z <= b.maxZ + pad
    ) {
      return true;
    }
  }
  return false;
}

function fillInstanced(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  placements: readonly Placement[],
  castShadow = true
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, placements.length));
  inst.count = placements.length;
  inst.castShadow = castShadow;
  inst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  return inst;
}

/**
 * Generates instanced props (barrels, crates, bottles, trash cans, lamps, Model T cars,
 * hay bales, fences, trees, harbor cranes/boats) and the moving railway train.
 */
export function buildProps(
  config: MapConfig,
  districts: readonly District[],
  lampPositions: readonly Vec2[],
  rng: SeededRandom,
  getHeightAt: (x: number, z: number) => number,
  buildingColliders: readonly AABB[]
): PropsBuildResult {
  const group = new THREE.Group();
  group.name = 'HarlowBayProps';
  const propColliders: AABB[] = [];

  const barrels: Placement[] = [];
  const crates: Placement[] = [];
  const bottles: Placement[] = [];
  const trashCans: Placement[] = [];
  const cars: Placement[] = [];
  const hayBales: Placement[] = [];
  const fences: Placement[] = [];
  const trees: Placement[] = [];

  // 1. Street lamp posts & warm bulbs along paved roads
  const lampPostMat = new THREE.MeshStandardMaterial({ color: 0x22252a, metalness: 0.6, roughness: 0.45 });
  const lampBulbMaterial = new THREE.MeshStandardMaterial({
    color: 0xffdf9e,
    emissive: config.dayNight.lampWarmColor,
    emissiveIntensity: 1.1,
    roughness: 0.25
  });

  const lampPlacements: Placement[] = lampPositions.map((lp) => ({
    x: lp.x,
    y: Math.max(0, getHeightAt(lp.x, lp.z)) + 2.2,
    z: lp.z,
    rotY: 0,
    scale: 1
  }));
  const bulbPlacements: Placement[] = lampPositions.map((lp) => ({
    x: lp.x,
    y: Math.max(0, getHeightAt(lp.x, lp.z)) + 4.5,
    z: lp.z,
    rotY: 0,
    scale: 1
  }));

  group.add(fillInstanced(new THREE.CylinderGeometry(0.1, 0.16, 4.4, 8), lampPostMat, lampPlacements));
  group.add(fillInstanced(new THREE.SphereGeometry(0.28, 8, 8), lampBulbMaterial, bulbPlacements, false));

  for (let i = 0; i < lampPositions.length; i++) {
    const lp = lampPositions[i];
    const y = Math.max(0, getHeightAt(lp.x, lp.z));
    propColliders.push({
      id: `lamp_${i}`,
      minX: lp.x - 0.3,
      maxX: lp.x + 0.3,
      minY: y,
      maxY: y + 4.5,
      minZ: lp.z - 0.3,
      maxZ: lp.z + 0.3
    });
  }

  // 2. District-specific prop scatter
  for (const d of districts) {
    const baseCount = d.id === 'downtown' ? 85 : 35;
    const count = Math.round(baseCount * d.style.propDensity);
    for (let i = 0; i < count; i++) {
      const x = rng.range(d.bounds.minX + 8, d.bounds.maxX - 8);
      const z = rng.range(d.bounds.minZ + 8, d.bounds.maxZ - 8);
      if (Math.abs(z - config.river.zCenter) < config.river.width * 0.65 || z > 250) continue;
      if (overlapsAny(x, z, 2.5, buildingColliders)) continue;

      const y = Math.max(0, getHeightAt(x, z));
      const rotY = rng.range(0, Math.PI * 2);

      if (d.id === 'harbor') {
        if (rng.chance(0.5)) {
          crates.push({ x, y: y + 0.55, z, rotY, scale: rng.range(0.9, 1.35) });
          propColliders.push({ id: `crate_${crates.length}`, minX: x - 0.7, maxX: x + 0.7, minY: y, maxY: y + 1.3, minZ: z - 0.7, maxZ: z + 0.7 });
        } else {
          barrels.push({ x, y: y + 0.48, z, rotY, scale: 1 });
          propColliders.push({ id: `barrel_${barrels.length}`, minX: x - 0.45, maxX: x + 0.45, minY: y, maxY: y + 1.0, minZ: z - 0.45, maxZ: z + 0.45 });
        }
      } else if (d.id === 'farmland') {
        if (rng.chance(0.45)) {
          hayBales.push({ x, y: y + 0.5, z, rotY, scale: 1 });
          propColliders.push({ id: `hay_${hayBales.length}`, minX: x - 0.75, maxX: x + 0.75, minY: y, maxY: y + 1.0, minZ: z - 0.75, maxZ: z + 0.75 });
        } else if (rng.chance(0.5)) {
          trees.push({ x, y: y + 2.4, z, rotY, scale: rng.range(0.85, 1.35) });
          propColliders.push({ id: `tree_${trees.length}`, minX: x - 0.5, maxX: x + 0.5, minY: y, maxY: y + 5, minZ: z - 0.5, maxZ: z + 0.5 });
        } else {
          fences.push({ x, y: y + 0.55, z, rotY, scale: 1 });
        }
      } else if (d.id === 'rich_district') {
        if (rng.chance(0.6)) {
          trees.push({ x, y: y + 2.4, z, rotY, scale: rng.range(0.9, 1.25) });
          propColliders.push({ id: `tree_${trees.length}`, minX: x - 0.5, maxX: x + 0.5, minY: y, maxY: y + 5, minZ: z - 0.5, maxZ: z + 0.5 });
        } else {
          fences.push({ x, y: y + 0.55, z, rotY, scale: 1 });
        }
      } else if (d.id === 'downtown') {
        // Denser Downtown alley & street props (crates, barrels, trash cans, bottles)
        if (rng.chance(0.32)) {
          trashCans.push({ x, y: y + 0.45, z, rotY, scale: 1 });
        } else if (rng.chance(0.5)) {
          crates.push({ x, y: y + 0.55, z, rotY, scale: rng.range(0.8, 1.15) });
          propColliders.push({ id: `dt_crate_${crates.length}`, minX: x - 0.6, maxX: x + 0.6, minY: y, maxY: y + 1.1, minZ: z - 0.6, maxZ: z + 0.6 });
        } else if (rng.chance(0.65)) {
          barrels.push({ x, y: y + 0.48, z, rotY, scale: 1 });
        } else {
          bottles.push({ x, y: y + 0.18, z, rotY, scale: 1 });
        }
      } else {
        // City districts: trash cans, barrels, bottles
        if (rng.chance(0.4)) {
          trashCans.push({ x, y: y + 0.45, z, rotY, scale: 1 });
        } else if (rng.chance(0.6)) {
          barrels.push({ x, y: y + 0.48, z, rotY, scale: 1 });
        } else {
          bottles.push({ x, y: y + 0.18, z, rotY, scale: 1 });
        }
      }
    }
  }

  // 3. Parked 1920s Model T cars along paved roads
  for (const road of config.roads) {
    if (road.kind !== 'paved' || road.points.length < 2) continue;
    const a = road.points[0];
    const b = road.points[1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 40) continue;

    const angle = Math.atan2(dx, dz);
    for (let d = 32; d < len - 32; d += 58) {
      if (!rng.chance(0.65)) continue;
      const t = d / len;
      const cx = a.x + dx * t + (Math.abs(dz) > Math.abs(dx) ? 4.2 : 0);
      const cz = a.z + dz * t + (Math.abs(dx) > Math.abs(dz) ? 4.2 : 0);
      if (Math.abs(cz - config.river.zCenter) < config.river.width * 0.65) continue;

      const y = Math.max(0, getHeightAt(cx, cz));
      cars.push({ x: cx, y: y + 0.65, z: cz, rotY: angle, scale: 1 });
      propColliders.push({
        id: `car_${cars.length}`,
        minX: cx - 1.4,
        maxX: cx + 1.4,
        minY: y,
        maxY: y + 1.8,
        minZ: cz - 1.9,
        maxZ: cz + 1.9
      });
    }
  }

  // Build InstancedMeshes with shared materials
  group.add(
    fillInstanced(
      new THREE.CylinderGeometry(0.36, 0.36, 0.96, 10),
      new THREE.MeshStandardMaterial({ color: 0x7a4b26, roughness: 0.85 }),
      barrels
    )
  );
  group.add(
    fillInstanced(
      new THREE.BoxGeometry(1.1, 1.1, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x8a653b, roughness: 0.9 }),
      crates
    )
  );
  group.add(
    fillInstanced(
      new THREE.CylinderGeometry(0.06, 0.08, 0.34, 6),
      new THREE.MeshStandardMaterial({ color: 0x5c8a58, roughness: 0.3 }),
      bottles,
      false
    )
  );
  group.add(
    fillInstanced(
      new THREE.CylinderGeometry(0.3, 0.28, 0.9, 10),
      new THREE.MeshStandardMaterial({ color: 0x575d63, metalness: 0.5, roughness: 0.55 }),
      trashCans
    )
  );
  group.add(
    fillInstanced(
      new THREE.BoxGeometry(1.8, 1.3, 3.6),
      new THREE.MeshStandardMaterial({ color: 0x1e2124, metalness: 0.45, roughness: 0.4 }),
      cars
    )
  );
  group.add(
    fillInstanced(
      new THREE.CylinderGeometry(0.55, 0.55, 1.2, 10),
      new THREE.MeshStandardMaterial({ color: 0xc2a253, roughness: 0.95 }),
      hayBales
    )
  );
  group.add(
    fillInstanced(
      new THREE.BoxGeometry(3.0, 1.1, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x7c5a3c, roughness: 0.9 }),
      fences
    )
  );
  group.add(
    fillInstanced(
      new THREE.ConeGeometry(1.6, 4.8, 7),
      new THREE.MeshStandardMaterial({ color: 0x2f4f2b, roughness: 0.92 }),
      trees
    )
  );

  // 4. Harbor cranes & fishing boats
  const craneMat = new THREE.MeshStandardMaterial({ color: 0x8f4329, roughness: 0.7, metalness: 0.35 });
  for (const cx of [-140, 110]) {
    const crane = new THREE.Group();
    crane.position.set(cx, 0, 248);
    const mast = new THREE.Mesh(new THREE.BoxGeometry(1.4, 12, 1.4), craneMat);
    mast.position.y = 6;
    const boom = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 11), craneMat);
    boom.position.set(0, 11.5, 4);
    boom.rotation.x = 0.25;
    crane.add(mast, boom);
    group.add(crane);
  }

  const boatMat = new THREE.MeshStandardMaterial({ color: 0xd2c7b3, roughness: 0.8 });
  for (const bx of [-210, -90, 90, 210]) {
    const boat = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 9.5), boatMat);
    boat.position.set(bx, 0.2, 276);
    boat.castShadow = true;
    group.add(boat);
  }

  // 5. Moving 1920s freight train along the railway
  const trainGroup = new THREE.Group();
  const locoMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.5, roughness: 0.5 });
  const boxcarMat = new THREE.MeshStandardMaterial({ color: 0x7a382b, roughness: 0.85 });

  const loco = new THREE.Mesh(new THREE.BoxGeometry(10, 3.2, 2.8), locoMat);
  loco.position.set(0, 1.8, 0);
  loco.castShadow = true;
  const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 1.4, 8), locoMat);
  stack.position.set(3.4, 4.0, 0);
  trainGroup.add(loco, stack);

  for (let c = 1; c <= 2; c++) {
    const car = new THREE.Mesh(new THREE.BoxGeometry(11, 2.9, 2.7), boxcarMat);
    car.position.set(-c * 12.2, 1.65, 0);
    car.castShadow = true;
    trainGroup.add(car);
  }

  const railStart = config.railway.points[0]?.x ?? -295;
  const railEnd = config.railway.points[1]?.x ?? 295;
  const railZ = config.railway.points[0]?.z ?? 166;
  let trainX = railStart;
  trainGroup.position.set(trainX, 0.15, railZ);
  group.add(trainGroup);

  const updateTrain = (dt: number) => {
    trainX += config.railway.trainSpeed * dt;
    if (trainX > railEnd + 40) {
      trainX = railStart - 30;
    }
    trainGroup.position.x = trainX;
  };

  return { group, propColliders, lampBulbMaterial, updateTrain };
}
