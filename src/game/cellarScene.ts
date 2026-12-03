import * as THREE from 'three';
import type { Station } from '../core/station';

export interface InteractableTarget {
  kind: 'station' | 'supply_crate' | 'drop_box';
  id: string;
  label: string;
  mesh: THREE.Object3D;
  station?: Station;
}

export interface CellarWorld {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  interactables: InteractableTarget[];
  progressBars: Map<string, THREE.Mesh>;
  updateVisuals: (timeSeconds: number) => void;
}

function createBox(
  w: number,
  h: number,
  d: number,
  color: number,
  roughness = 0.85
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createCylinder(
  rTop: number,
  rBot: number,
  h: number,
  color: number,
  metalness = 0.2
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rTop, rBot, h, 14);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildStationMesh(station: Station): { group: THREE.Group; bar: THREE.Mesh } {
  const group = new THREE.Group();

  if (station.type === 'mash_tub') {
    const tub = createCylinder(0.7, 0.6, 0.95, 0x6b4423);
    tub.position.y = 0.475;
    group.add(tub);
  } else if (station.type === 'fermenter') {
    const vat = createCylinder(0.58, 0.58, 1.35, 0x5c3a1e);
    vat.position.y = 0.675;
    const band = createCylinder(0.6, 0.6, 0.1, 0x3a3a3a, 0.7);
    band.position.y = 0.95;
    group.add(vat, band);
  } else if (station.type === 'still') {
    const pot = createCylinder(0.55, 0.65, 1.0, 0xb86f38, 0.75);
    pot.position.y = 0.5;
    const neck = createCylinder(0.16, 0.3, 0.7, 0xc87d42, 0.8);
    neck.position.y = 1.3;
    const coil = createCylinder(0.28, 0.28, 0.6, 0x4b5358, 0.6);
    coil.position.set(0.65, 0.75, 0);
    group.add(pot, neck, coil);
  } else if (station.type === 'barrel_rack') {
    const frame = createBox(1.5, 0.9, 0.9, 0x472d18);
    frame.position.y = 0.45;
    const barrel = createCylinder(0.36, 0.36, 1.1, 0x7a4a24);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.y = 1.05;
    group.add(frame, barrel);
  } else {
    const table = createBox(1.6, 0.85, 0.9, 0x634124);
    table.position.y = 0.425;
    const bottle = createCylinder(0.08, 0.1, 0.34, 0x7aa378, 0.1);
    bottle.position.set(-0.25, 1.02, 0);
    group.add(table, bottle);
  }

  // Floating status indicator bar above station
  const barGeo = new THREE.BoxGeometry(0.9, 0.08, 0.08);
  const barMat = new THREE.MeshBasicMaterial({ color: 0x3b2c1d });
  const bar = new THREE.Mesh(barGeo, barMat);
  bar.position.y = 1.85;
  group.add(bar);

  return { group, bar };
}

export function createCellarScene(stations: Station[]): CellarWorld {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0b10);
  scene.fog = new THREE.Fog(0x0d0b10, 8, 22);

  const camera = new THREE.PerspectiveCamera(
    70,
    window.innerWidth / window.innerHeight,
    0.1,
    50
  );
  camera.position.set(0, 1.65, 4.2);

  // Warm interior ambient + cold blue moonlight accent
  const ambient = new THREE.AmbientLight(0x4a3828, 0.8);
  scene.add(ambient);

  const bulbA = new THREE.PointLight(0xffb454, 18, 12);
  bulbA.position.set(-2.5, 3.1, 0);
  bulbA.castShadow = true;
  scene.add(bulbA);

  const bulbB = new THREE.PointLight(0xffaa44, 18, 12);
  bulbB.position.set(2.5, 3.1, 0);
  bulbB.castShadow = true;
  scene.add(bulbB);

  const moonlight = new THREE.DirectionalLight(0x4a78b8, 0.65);
  moonlight.position.set(4, 4, 6);
  scene.add(moonlight);

  // Cellar floor, walls, ceiling
  const floor = createBox(14, 0.2, 10, 0x2d241d, 0.95);
  floor.position.y = -0.1;
  scene.add(floor);

  const backWall = createBox(14, 3.8, 0.3, 0x3b2922, 0.95);
  backWall.position.set(0, 1.8, -5);
  const frontWall = createBox(14, 3.8, 0.3, 0x3b2922, 0.95);
  frontWall.position.set(0, 1.8, 5);
  const leftWall = createBox(0.3, 3.8, 10, 0x35251e, 0.95);
  leftWall.position.set(-7, 1.8, 0);
  const rightWall = createBox(0.3, 3.8, 10, 0x35251e, 0.95);
  rightWall.position.set(7, 1.8, 0);
  const ceiling = createBox(14, 0.2, 10, 0x201712, 0.95);
  ceiling.position.y = 3.7;
  scene.add(backWall, frontWall, leftWall, rightWall, ceiling);

  const interactables: InteractableTarget[] = [];
  const progressBars = new Map<string, THREE.Mesh>();

  const positions: [number, number][] = [
    [-4.6, -2.5],
    [-2.3, -2.8],
    [0.0, -2.8],
    [2.4, -2.8],
    [4.7, -2.4]
  ];

  stations.forEach((station, idx) => {
    const { group, bar } = buildStationMesh(station);
    const [x, z] = positions[idx] ?? [idx * 2 - 4, -2.5];
    group.position.set(x, 0, z);
    scene.add(group);
    progressBars.set(station.id, bar);

    interactables.push({
      kind: 'station',
      id: station.id,
      label: station.name,
      mesh: group,
      station
    });
  });

  // Supply Crate (raw ingredients)
  const crate = createBox(1.2, 0.85, 1.0, 0x7c5832);
  crate.position.set(-5.0, 0.425, 2.2);
  scene.add(crate);
  interactables.push({
    kind: 'supply_crate',
    id: 'supply_crate',
    label: 'Ingredient Supply Crate',
    mesh: crate
  });

  // Drop Box / Ledger (sell finished spirits)
  const dropBox = createBox(1.2, 1.0, 1.0, 0x3a4d39);
  dropBox.position.set(5.0, 0.5, 2.2);
  scene.add(dropBox);
  interactables.push({
    kind: 'drop_box',
    id: 'drop_box',
    label: 'Speakeasy Drop Box (Sell Stock)',
    mesh: dropBox
  });

  const updateVisuals = (timeSeconds: number) => {
    bulbA.intensity = 17 + Math.sin(timeSeconds * 4.3) * 0.8;
    for (const station of stations) {
      const bar = progressBars.get(station.id);
      if (!bar) continue;
      const mat = bar.material as THREE.MeshBasicMaterial;
      if (station.output.length > 0) {
        mat.color.setHex(0x6ea864);
        bar.scale.x = 1;
      } else if (station.isRunning()) {
        mat.color.setHex(0xe29b38);
        bar.scale.x = Math.max(0.12, station.getProgress());
      } else {
        mat.color.setHex(0x3b2c1d);
        bar.scale.x = 1;
      }
    }
  };

  return { scene, camera, interactables, progressBars, updateVisuals };
}
