import * as THREE from 'three';
import mapJson from './data/map.json';
import { DayNightController } from './world/DayNight';
import { findDistrictAt } from './world/District';
import { InteriorManager } from './world/InteriorManager';
import { MapGenerator } from './world/MapGenerator';
import { MiniMap } from './world/MiniMap';
import { PolicePatrolManager } from './world/PolicePatrol';
import type { MapConfig } from './world/types';
import './style.css';

const mapConfig = mapJson as MapConfig;

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="film-overlay"></div>
  <div class="crosshair"></div>
  <div class="prompt-banner" id="poi-prompt"></div>
  <div id="debug-panel" style="position:fixed;top:14px;left:14px;background:rgba(18,14,10,0.86);border:1px solid #b88b4a;padding:10px 14px;font-size:13px;line-height:1.5;border-radius:4px;z-index:15;">
    <div><strong style="color:#e29b38">${mapConfig.name}</strong> (Harlow Bay Open World)</div>
    <div id="dbg-fps">FPS: --</div>
    <div id="dbg-time">Time: --</div>
    <div id="dbg-district">District: --</div>
    <div id="dbg-coords">Pos: 0, 0, 0</div>
    <div id="dbg-chunks">Active Chunks: --</div>
    <div style="color:#bba98b;font-size:11px;margin-top:4px;">WASD Move • Shift Run • [E] Enter/Exit Door • [M] Minimap • [T] +2h • [R] Rain • [G] Fog • [F1] Debug</div>
  </div>
`;

const debugPanel = document.getElementById('debug-panel')!;
const poiPromptEl = document.getElementById('poi-prompt')!;
debugPanel.firstElementChild!.innerHTML = `<strong style="color:#e29b38">${mapConfig.name}</strong> (Harlow Bay + Interiors)`;
const fpsEl = document.getElementById('dbg-fps')!;
const timeEl = document.getElementById('dbg-time')!;
const districtEl = document.getElementById('dbg-district')!;
const coordsEl = document.getElementById('dbg-coords')!;
const chunksEl = document.getElementById('dbg-chunks')!;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 450);
camera.position.set(-70, 2.2, 60);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

const mapGen = new MapGenerator(mapConfig);
scene.add(mapGen.rootGroup);

const minimap = new MiniMap(app, mapConfig);
const interiorManager = new InteriorManager();

const policePatrols = new PolicePatrolManager(
  mapGen.navGrid,
  ['downtown', 'rich_district'],
  mapGen.terrain.getHeightAt
);
mapGen.rootGroup.add(policePatrols.group);

const patrolDebugOverlay = policePatrols.createDebugOverlay();
patrolDebugOverlay.visible = false;
mapGen.rootGroup.add(patrolDebugOverlay);

const colliderWireframes = mapGen.colliders.createDebugWireframes();
colliderWireframes.visible = false;
scene.add(colliderWireframes);

let navDebugPoints: THREE.Points | null = null;
let navDebugLastX = 9999;
let navDebugLastZ = 9999;

const dayNight = new DayNightController(
  scene,
  mapConfig.dayNight,
  mapGen.buildingGenerator.getWindowMaterial(),
  mapGen.props.lampBulbMaterial
);

// Minimal first-person test controller
let yaw = 0;
let pitch = 0;
let velocityY = 0;
let debugVisible = true;
const keys = new Set<string>();

renderer.domElement.addEventListener('click', () => {
  renderer.domElement.requestPointerLock();
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-1.35, Math.min(1.35, pitch - e.movementY * 0.0022));
  camera.rotation.order = 'YXZ';
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
});

document.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'F1') {
    e.preventDefault();
    debugVisible = !debugVisible;
    debugPanel.style.display = debugVisible ? 'block' : 'none';
    colliderWireframes.visible = debugVisible;
    patrolDebugOverlay.visible = debugVisible;
    if (navDebugPoints) navDebugPoints.visible = debugVisible;
  } else if (e.code === 'KeyE') {
    const activeInt = interiorManager.getActiveInterior();
    if (activeInt) {
      const distToTrapdoor = Math.hypot(
        camera.position.x - activeInt.trapdoorPos.x,
        camera.position.z - activeInt.trapdoorPos.z
      );
      if (distToTrapdoor < 3.2) {
        const restored = interiorManager.exitInterior(mapGen.rootGroup);
        if (restored) {
          camera.position.copy(restored.position);
          yaw = restored.yaw;
          camera.rotation.y = yaw;
        }
      }
    } else {
      const nearbyPoi = interiorManager.findNearestPoi(
        camera.position.x,
        camera.position.z,
        mapConfig.pois
      );
      if (nearbyPoi) {
        interiorManager.enterPoi(nearbyPoi, mapGen.rootGroup, camera.position, yaw);
      }
    }
  } else if (e.code === 'KeyM') {
    minimap.toggle();
  } else if (e.code === 'KeyT') {
    dayNight.setTimeOfDay(dayNight.gameHour + 2);
  } else if (e.code === 'KeyR') {
    dayNight.setRainEnabled(!dayNight.getWeatherState().rainEnabled);
  } else if (e.code === 'KeyG') {
    const w = dayNight.getWeatherState();
    dayNight.setFogEnabled(true, w.fogDensity > 0.008 ? 0.0042 : 0.015);
  }
});

document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let lastTime = performance.now();
let frames = 0;
let fpsTimer = 0;

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  const speed = keys.has('ShiftLeft') ? 26 : 12;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const move = new THREE.Vector3();

  if (keys.has('KeyW')) move.add(forward);
  if (keys.has('KeyS')) move.sub(forward);
  if (keys.has('KeyD')) move.add(right);
  if (keys.has('KeyA')) move.sub(right);

  const activeInt = interiorManager.getActiveInterior();

  if (move.lengthSq() > 0) {
    move.normalize().multiplyScalar(speed * dt);
    const half = mapConfig.size * 0.5 - 4;
    camera.position.x = Math.max(-half, Math.min(half, camera.position.x + move.x));
    camera.position.z = Math.max(-half, Math.min(half, camera.position.z + move.z));
    if (activeInt) {
      activeInt.colliders.resolveCapsule(camera.position, 0.55, 1.8);
    } else {
      mapGen.colliders.resolveCapsule(camera.position, 0.55, 1.8);
    }
  }

  const groundY = activeInt
    ? 1.8
    : Math.max(0, mapGen.terrain.getHeightAt(camera.position.x, camera.position.z)) + 1.8;
  velocityY -= 22 * dt;
  camera.position.y += velocityY * dt;
  if (camera.position.y <= groundY) {
    camera.position.y = groundY;
    velocityY = 0;
  }

  let activeChunks = 0;
  if (activeInt) {
    // Exterior world is paused & unloaded while inside an interior
    const distTrap = Math.hypot(
      camera.position.x - activeInt.trapdoorPos.x,
      camera.position.z - activeInt.trapdoorPos.z
    );
    if (distTrap < 3.2) {
      poiPromptEl.textContent = '[E] Climb Trapdoor to Harlow Bay';
      poiPromptEl.classList.add('visible');
    } else {
      poiPromptEl.classList.remove('visible');
    }
    renderer.render(activeInt.scene, camera);
  } else {
    activeChunks = mapGen.updateStreaming(camera.position.x, camera.position.z, 3, camera);
    dayNight.update(dt, camera.position.x, camera.position.z);
    mapGen.terrain.updateWater(now / 1000);
    mapGen.props.updateTrain(dt);
    mapGen.props.updateLife(dt, now / 1000);
    policePatrols.update(dt);
    minimap.render(camera.position.x, camera.position.z, yaw);

    const nearbyPoi = interiorManager.findNearestPoi(
      camera.position.x,
      camera.position.z,
      mapConfig.pois
    );
    if (nearbyPoi) {
      poiPromptEl.textContent = `[E] Enter ${nearbyPoi.name}`;
      poiPromptEl.classList.add('visible');
    } else {
      poiPromptEl.classList.remove('visible');
    }
    renderer.render(scene, camera);
  }

  frames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.4) {
    const fps = Math.round(frames / fpsTimer);
    const { calls, triangles } = renderer.info.render;
    fpsEl.textContent = `FPS: ${fps} | Calls: ${calls} | Tris: ${triangles} | Bldgs: ${mapGen.buildingColliders.length}`;
    frames = 0;
    fpsTimer = 0;
  }

  if (debugVisible) {
    if (!activeInt && Math.hypot(camera.position.x - navDebugLastX, camera.position.z - navDebugLastZ) > 6) {
      if (navDebugPoints) scene.remove(navDebugPoints);
      navDebugPoints = mapGen.navGrid.buildLocalDebugMesh(camera.position.x, camera.position.z, 18);
      scene.add(navDebugPoints);
      navDebugLastX = camera.position.x;
      navDebugLastZ = camera.position.z;
    }
    const d = findDistrictAt(mapGen.districts, camera.position.x, camera.position.z);
    const w = dayNight.getWeatherState();
    timeEl.textContent = `Time: ${dayNight.getFormattedTime()} | Rain: ${w.rainEnabled ? 'ON' : 'OFF'}`;
    districtEl.textContent = activeInt
      ? `Interior: ${activeInt.poi.name} (Exterior Paused)`
      : `District: ${d?.name ?? 'Open Water / Border'}`;
    coordsEl.textContent = `Pos: ${camera.position.x.toFixed(1)}, ${camera.position.y.toFixed(1)}, ${camera.position.z.toFixed(1)}`;
    chunksEl.textContent = `Active Chunks: ${activeChunks} / ${mapGen.chunks.size}`;
  }
}

requestAnimationFrame(animate);
