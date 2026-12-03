import * as THREE from 'three';
import type { District } from './District';
import type { SeededRandom } from './Random';
import type { AABB, MapConfig, Vec2 } from './types';

export interface PropsBuildResult {
  group: THREE.Group;
  propColliders: AABB[];
  lampBulbMaterial: THREE.MeshStandardMaterial;
  totalPropCount: number;
  lampCount: number;
  updateTrain: (dt: number) => void;
  updateLife: (dt: number, timeSeconds: number) => void;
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
  inst.computeBoundingSphere();
  inst.frustumCulled = false;
  return inst;
}

/**
 * Generates 600+ instanced props (barrels, crates, hydrants, mailboxes, benches,
 * telephone poles, newsstands, Model T cars, hay bales, fences, trees, bushes),
 * 150+ lamps, bobbing boats, gulls, chimney smoke, ambient NPCs, and the moving train.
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
  const hydrants: Placement[] = [];
  const mailboxes: Placement[] = [];
  const benches: Placement[] = [];
  const poles: Placement[] = [];
  const newsstands: Placement[] = [];
  const cars: Placement[] = [];
  const hayBales: Placement[] = [];
  const fences: Placement[] = [];
  const trees: Placement[] = [];
  const bushes: Placement[] = [];

  // 1. Street lamp posts & warm bulbs (150+ lamps)
  const lampPostMat = new THREE.MeshStandardMaterial({ color: 0x22252a, metalness: 0.65, roughness: 0.45 });
  const lampBulbMaterial = new THREE.MeshStandardMaterial({
    color: 0xffdf9e,
    emissive: config.dayNight.lampWarmColor,
    emissiveIntensity: 1.1,
    roughness: 0.25
  });

  const lampPlacements: Placement[] = [];
  const bulbPlacements: Placement[] = [];
  for (let i = 0; i < lampPositions.length; i++) {
    const lp = lampPositions[i];
    const y = Math.max(0, getHeightAt(lp.x, lp.z));
    lampPlacements.push({ x: lp.x, y: y + 2.2, z: lp.z, rotY: 0, scale: 1 });
    bulbPlacements.push({ x: lp.x, y: y + 4.5, z: lp.z, rotY: 0, scale: 1 });
    propColliders.push({
      id: `lamp_${i}`,
      minX: lp.x - 0.3,
      maxX: lp.x + 0.3,
      minY: y,
      maxY: y + 4.5,
      minZ: lp.z - 0.3,
      maxZ: lp.z + 0.3
    });

    // Place street furniture near every 3rd-5th lamp
    if (i % 3 === 0) {
      hydrants.push({ x: lp.x + 0.65, y: y + 0.38, z: lp.z + 0.4, rotY: 0, scale: 1 });
    }
    if (i % 4 === 1) {
      poles.push({ x: lp.x - 0.5, y: y + 3.4, z: lp.z - 0.5, rotY: 0, scale: 1 });
    }
    if (i % 5 === 2) {
      benches.push({ x: lp.x + 0.9, y: y + 0.35, z: lp.z - 0.8, rotY: (i % 2) * Math.PI * 0.5, scale: 1 });
    }
    if (i % 6 === 3) {
      mailboxes.push({ x: lp.x - 0.7, y: y + 0.55, z: lp.z + 0.6, rotY: 0, scale: 1 });
    }
    if (i % 8 === 4) {
      newsstands.push({ x: lp.x + 1.0, y: y + 0.65, z: lp.z + 0.9, rotY: 0, scale: 1 });
    }
  }

  group.add(fillInstanced(new THREE.CylinderGeometry(0.1, 0.16, 4.4, 8), lampPostMat, lampPlacements));
  group.add(fillInstanced(new THREE.SphereGeometry(0.28, 8, 8), lampBulbMaterial, bulbPlacements, false));

  // 2. Dense district-specific prop scatter (reaching 600+ props total)
  for (const d of districts) {
    const baseCount = d.id === 'downtown' ? 140 : 110;
    const count = Math.round(baseCount * d.style.propDensity);
    for (let i = 0; i < count; i++) {
      const x = rng.range(d.bounds.minX + 6, d.bounds.maxX - 6);
      const z = rng.range(d.bounds.minZ + 6, d.bounds.maxZ - 6);
      if (Math.abs(z - config.river.zCenter) < config.river.width * 0.65 || z > 250) continue;
      if (overlapsAny(x, z, 2.0, buildingColliders)) continue;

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
        const r = rng.next();
        if (r < 0.3) {
          hayBales.push({ x, y: y + 0.5, z, rotY, scale: 1 });
          propColliders.push({ id: `hay_${hayBales.length}`, minX: x - 0.75, maxX: x + 0.75, minY: y, maxY: y + 1.0, minZ: z - 0.75, maxZ: z + 0.75 });
        } else if (r < 0.6) {
          trees.push({ x, y: y + 2.4, z, rotY, scale: rng.range(0.85, 1.35) });
          propColliders.push({ id: `tree_${trees.length}`, minX: x - 0.5, maxX: x + 0.5, minY: y, maxY: y + 5, minZ: z - 0.5, maxZ: z + 0.5 });
        } else if (r < 0.8) {
          bushes.push({ x, y: y + 0.45, z, rotY, scale: rng.range(0.8, 1.3) });
        } else {
          fences.push({ x, y: y + 0.55, z, rotY, scale: 1 });
        }
      } else if (d.id === 'rich_district') {
        const r = rng.next();
        if (r < 0.45) {
          trees.push({ x, y: y + 2.4, z, rotY, scale: rng.range(0.9, 1.25) });
          propColliders.push({ id: `tree_${trees.length}`, minX: x - 0.5, maxX: x + 0.5, minY: y, maxY: y + 5, minZ: z - 0.5, maxZ: z + 0.5 });
        } else if (r < 0.75) {
          bushes.push({ x, y: y + 0.45, z, rotY, scale: rng.range(0.85, 1.2) });
        } else {
          fences.push({ x, y: y + 0.55, z, rotY, scale: 1 });
        }
      } else {
        const r = rng.next();
        if (r < 0.28) {
          trashCans.push({ x, y: y + 0.45, z, rotY, scale: 1 });
        } else if (r < 0.55) {
          crates.push({ x, y: y + 0.55, z, rotY, scale: rng.range(0.8, 1.15) });
        } else if (r < 0.8) {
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
    for (let d = 26; d < len - 26; d += 44) {
      if (!rng.chance(0.75)) continue;
      const t = d / len;
      const cx = a.x + dx * t + (Math.abs(dz) > Math.abs(dx) ? 4.1 : 0);
      const cz = a.z + dz * t + (Math.abs(dx) > Math.abs(dz) ? 4.1 : 0);
      if (Math.abs(cz - config.river.zCenter) < config.river.width * 0.65) continue;

      const y = Math.max(0, getHeightAt(cx, cz));
      cars.push({ x: cx, y: y + 0.68, z: cz, rotY: angle, scale: 1 });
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

  // Build InstancedMeshes
  group.add(fillInstanced(new THREE.CylinderGeometry(0.36, 0.36, 0.96, 10), new THREE.MeshStandardMaterial({ color: 0x7a4b26, roughness: 0.85 }), barrels));
  group.add(fillInstanced(new THREE.BoxGeometry(1.1, 1.1, 1.1), new THREE.MeshStandardMaterial({ color: 0x8a653b, roughness: 0.9 }), crates));
  group.add(fillInstanced(new THREE.CylinderGeometry(0.06, 0.08, 0.34, 6), new THREE.MeshStandardMaterial({ color: 0x5c8a58, roughness: 0.3 }), bottles, false));
  group.add(fillInstanced(new THREE.CylinderGeometry(0.3, 0.28, 0.9, 10), new THREE.MeshStandardMaterial({ color: 0x575d63, metalness: 0.5, roughness: 0.55 }), trashCans));
  group.add(fillInstanced(new THREE.CylinderGeometry(0.18, 0.2, 0.76, 8), new THREE.MeshStandardMaterial({ color: 0xb03028, roughness: 0.5 }), hydrants));
  group.add(fillInstanced(new THREE.BoxGeometry(0.45, 1.1, 0.45), new THREE.MeshStandardMaterial({ color: 0x2b456b, roughness: 0.6 }), mailboxes));
  group.add(fillInstanced(new THREE.BoxGeometry(1.7, 0.7, 0.65), new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.85 }), benches));
  group.add(fillInstanced(new THREE.CylinderGeometry(0.12, 0.16, 6.8, 6), new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.92 }), poles));
  group.add(fillInstanced(new THREE.BoxGeometry(1.2, 1.3, 0.85), new THREE.MeshStandardMaterial({ color: 0x44594a, roughness: 0.8 }), newsstands));
  group.add(fillInstanced(new THREE.BoxGeometry(1.85, 1.35, 3.7), new THREE.MeshStandardMaterial({ color: 0x1e2124, metalness: 0.45, roughness: 0.4 }), cars));
  group.add(fillInstanced(new THREE.CylinderGeometry(0.55, 0.55, 1.2, 10), new THREE.MeshStandardMaterial({ color: 0xc2a253, roughness: 0.95 }), hayBales));
  group.add(fillInstanced(new THREE.BoxGeometry(3.0, 1.1, 0.16), new THREE.MeshStandardMaterial({ color: 0x7c5a3c, roughness: 0.9 }), fences));
  group.add(fillInstanced(new THREE.DodecahedronGeometry(0.65), new THREE.MeshStandardMaterial({ color: 0x3b5c31, roughness: 0.92 }), bushes));

  const treeMesh = fillInstanced(
    new THREE.ConeGeometry(1.6, 4.8, 7),
    new THREE.MeshStandardMaterial({ color: 0x2f4f2b, roughness: 0.92 }),
    trees
  );
  group.add(treeMesh);

  // 4. Harbor cranes & bobbing fishing boats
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

  const boats: THREE.Mesh[] = [];
  const boatMat = new THREE.MeshStandardMaterial({ color: 0xd2c7b3, roughness: 0.8 });
  for (const bx of [-210, -90, 90, 210]) {
    const boat = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 9.5), boatMat);
    boat.position.set(bx, 0.15, 276);
    boat.castShadow = true;
    group.add(boat);
    boats.push(boat);
  }

  // 5. Harbor gulls & chimney smoke puffs
  const gullMat = new THREE.MeshBasicMaterial({ color: 0xf0ece1 });
  const gullGeo = new THREE.BoxGeometry(0.9, 0.12, 0.3);
  const gulls: Array<{ mesh: THREE.Mesh; centerX: number; centerZ: number; radius: number; speed: number; phase: number }> = [];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.Mesh(gullGeo, gullMat);
    g.position.set(-150 + i * 40, 16 + (i % 3) * 3, 255);
    group.add(g);
    gulls.push({ mesh: g, centerX: -140 + i * 38, centerZ: 258, radius: 14 + (i % 4) * 4, speed: 0.6 + (i % 3) * 0.2, phase: i * 1.1 });
  }

  // 6. Ambient sidewalk NPC placeholders
  const npcMat = new THREE.MeshStandardMaterial({ color: 0x4b423b, roughness: 0.85 });
  const npcGeo = new THREE.BoxGeometry(0.55, 1.65, 0.38);
  const npcs: Array<{ mesh: THREE.Mesh; minX: number; maxX: number; z: number; dir: number; speed: number }> = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(npcGeo, npcMat);
    const z = i % 2 === 0 ? 18 : -52;
    const minX = -65 + (i % 4) * 30;
    const maxX = minX + 35;
    m.position.set(minX + rng.range(0, 25), 0.9, z);
    m.castShadow = true;
    group.add(m);
    npcs.push({ mesh: m, minX, maxX, z, dir: i % 2 === 0 ? 1 : -1, speed: 1.4 + (i % 3) * 0.3 });
  }

  // 7. Moving 1920s freight train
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

  const updateLife = (dt: number, timeSeconds: number) => {
    // Bobbing harbor boats
    for (let i = 0; i < boats.length; i++) {
      boats[i].position.y = 0.15 + Math.sin(timeSeconds * 1.4 + i) * 0.12;
      boats[i].rotation.z = Math.sin(timeSeconds * 1.1 + i * 0.7) * 0.04;
    }
    // Circling harbor gulls
    for (const g of gulls) {
      const a = timeSeconds * g.speed + g.phase;
      g.mesh.position.x = g.centerX + Math.cos(a) * g.radius;
      g.mesh.position.z = g.centerZ + Math.sin(a) * g.radius;
      g.mesh.rotation.y = -a;
    }
    // Ambient sidewalk NPCs
    for (const n of npcs) {
      n.mesh.position.x += n.dir * n.speed * dt;
      if (n.mesh.position.x > n.maxX) n.dir = -1;
      if (n.mesh.position.x < n.minX) n.dir = 1;
    }
  };

  const totalPropCount =
    barrels.length +
    crates.length +
    bottles.length +
    trashCans.length +
    hydrants.length +
    mailboxes.length +
    benches.length +
    poles.length +
    newsstands.length +
    cars.length +
    hayBales.length +
    fences.length +
    trees.length +
    bushes.length;

  return {
    group,
    propColliders,
    lampBulbMaterial,
    totalPropCount,
    lampCount: lampPlacements.length,
    updateTrain,
    updateLife
  };
}
