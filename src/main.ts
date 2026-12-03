import * as THREE from 'three';
import { BrewingInventory } from './brewing/BrewingInventory';
import { BrewingManager } from './brewing/BrewingManager';
import { BrewingUI } from './brewing/BrewingUI';
import { RecipeSystem } from './brewing/RecipeSystem';
import { SaveSystem } from './brewing/SaveSystem';
import { EventBus } from './core/EventBus';
import brandsJson from './data/brands.json';
import itemsJson from './data/items.json';
import mapJson from './data/map.json';
import recipesJson from './data/recipes.json';
import stationsJson from './data/stations.json';
import { DayNightController } from './world/DayNight';
import { findDistrictAt } from './world/District';
import { InteractionRaycaster } from './world/InteractionRaycaster';
import { InteriorManager } from './world/InteriorManager';
import { MapGenerator } from './world/MapGenerator';
import { MiniMap } from './world/MiniMap';
import { PolicePatrolManager } from './world/PolicePatrol';
import { PostProcessingPipeline } from './world/PostProcessing';
import { WorldMapScreen } from './world/WorldMapScreen';
import type { MapConfig, Vec2 } from './world/types';
import './style.css';

const mapConfig = mapJson as MapConfig;

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="film-overlay"></div>
  <div class="crosshair"></div>
  <div class="prompt-banner" id="poi-prompt"></div>
  <div id="hover-tooltip" style="position:fixed;top:53%;left:50%;transform:translateX(-50%);background:rgba(18,14,10,0.88);border:1px solid #b88b4a;padding:4px 10px;font-size:12px;border-radius:3px;pointer-events:none;display:none;z-index:16;"></div>
  <div id="waypoint-hud" style="position:fixed;top:254px;right:14px;background:rgba(18,14,10,0.86);border:1px solid #b88b4a;padding:6px 10px;font-size:12px;border-radius:4px;display:none;z-index:16;"></div>
  <div class="modal-backdrop" id="building-modal-backdrop">
    <div class="station-modal" id="building-modal"></div>
  </div>
  <div id="f2-diagnostics" style="position:fixed;bottom:14px;left:14px;background:rgba(12,16,22,0.9);border:1px solid #4cc9f0;padding:10px 14px;font-size:12px;line-height:1.45;border-radius:4px;z-index:18;display:none;max-width:440px;">
    <div style="color:#4cc9f0;font-weight:bold;margin-bottom:4px;">F2 Diagnostics</div>
    <div id="f2-body">Loading...</div>
  </div>
  <div id="debug-panel" style="position:fixed;top:14px;left:14px;background:rgba(18,14,10,0.86);border:1px solid #b88b4a;padding:10px 14px;font-size:13px;line-height:1.5;border-radius:4px;z-index:15;display:none;">
    <div><strong style="color:#e29b38">${mapConfig.name}</strong> (Harlow Bay Interactive)</div>
    <div id="dbg-fps">FPS: --</div>
    <div id="dbg-time">Time: --</div>
    <div id="dbg-district">District: --</div>
    <div id="dbg-coords">Pos: 0, 0, 0</div>
    <div id="dbg-chunks">Active Chunks: --</div>
    <div id="dbg-ray">Raycast: None</div>
    <div style="color:#bba98b;font-size:11px;margin-top:4px;">WASD Move • Click/E Interact • [M] Map • [T] +2h • [R] Rain • [G] Fog • [Q] Quality • [F1] Debug</div>
  </div>
`;

const debugPanel = document.getElementById('debug-panel')!;
const f2Panel = document.getElementById('f2-diagnostics')!;
const f2Body = document.getElementById('f2-body')!;
const poiPromptEl = document.getElementById('poi-prompt')!;
const hoverTooltipEl = document.getElementById('hover-tooltip')!;
const waypointHudEl = document.getElementById('waypoint-hud')!;
const bldgBackdropEl = document.getElementById('building-modal-backdrop')!;
const bldgModalEl = document.getElementById('building-modal')!;
const fpsEl = document.getElementById('dbg-fps')!;
const timeEl = document.getElementById('dbg-time')!;
const districtEl = document.getElementById('dbg-district')!;
const coordsEl = document.getElementById('dbg-coords')!;
const chunksEl = document.getElementById('dbg-chunks')!;
const rayEl = document.getElementById('dbg-ray')!;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 2500);
camera.position.set(-70, 1.8, 56);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

const postFx = new PostProcessingPipeline(renderer, scene, camera);

const eventBus = new EventBus();
const mapGen = new MapGenerator(mapConfig);
scene.add(mapGen.rootGroup);

// 3D Waypoint Light Pillar + 3D A* Route Line
const waypointBeacon = new THREE.Mesh(
  new THREE.CylinderGeometry(0.45, 0.45, 42, 12, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
);
waypointBeacon.visible = false;
mapGen.rootGroup.add(waypointBeacon);

let routeLine3D: THREE.Line | null = null;
let activeWaypointPos: Vec2 | null = null;
let activeWaypointLabel = '';

function applyWaypoint(pos: Vec2, label: string): void {
  const path = mapGen.navGrid.findPath({ x: camera.position.x, z: camera.position.z }, pos);
  activeWaypointPos = pos;
  activeWaypointLabel = label;

  const wy = Math.max(0, mapGen.terrain.getHeightAt(pos.x, pos.z));
  waypointBeacon.position.set(pos.x, wy + 21, pos.z);
  waypointBeacon.visible = true;

  if (routeLine3D) {
    mapGen.rootGroup.remove(routeLine3D);
    routeLine3D.geometry.dispose();
  }
  if (path.length > 1) {
    const pts = path.map((p) => new THREE.Vector3(p.x, Math.max(0, mapGen.terrain.getHeightAt(p.x, p.z)) + 0.35, p.z));
    routeLine3D = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xffd166 })
    );
    mapGen.rootGroup.add(routeLine3D);
  }

  minimap.setRoute(pos, path);
  worldMap.setWaypoint(pos, path);
}

eventBus.on('WAYPOINT_SET', ({ position, label }) => {
  applyWaypoint(position, label);
});

const minimap = new MiniMap(app, mapConfig, 230, (pos) => {
  eventBus.emit('WAYPOINT_SET', { position: pos, label: `Pin (${Math.round(pos.x)}, ${Math.round(pos.z)})`, path: [] });
});

const worldMap = new WorldMapScreen(app, mapConfig, eventBus, (poi) => {
  const gy = Math.max(0, mapGen.terrain.getHeightAt(poi.position.x, poi.position.z));
  camera.position.set(poi.position.x, gy + 1.8, poi.position.z + 3);
});

const interiorManager = new InteriorManager();
const interactionRay = new InteractionRaycaster(scene, eventBus, 45);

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
dayNight.attachWorldLights(mapGen.roads.lampPositions, mapGen.roads.pavedMaterial);

// Brewing & Station System
const recipeSystem = new RecipeSystem(itemsJson, recipesJson, stationsJson, brandsJson);
const brewingManager = new BrewingManager(recipeSystem, eventBus);
const brewingInventory = new BrewingInventory(16, recipeSystem);
// Seed starter ingredients so the player can test brewing immediately in the cellar
brewingInventory.addItem({ itemId: 'corn', qty: 4, quality: 75 });
brewingInventory.addItem({ itemId: 'sugar', qty: 2, quality: 75 });
brewingInventory.addItem({ itemId: 'water', qty: 4, quality: 80 });
brewingInventory.addItem({ itemId: 'yeast', qty: 2, quality: 80 });
brewingInventory.addItem({ itemId: 'empty_bottle', qty: 2, quality: 80 });
brewingInventory.addItem({ itemId: 'cork', qty: 2, quality: 80 });
brewingInventory.addItem({ itemId: 'label_paper', qty: 2, quality: 80 });

const saveSystem = new SaveSystem();
const brewingUI = new BrewingUI(
  app,
  brewingManager,
  brewingInventory,
  saveSystem,
  () => dayNight.gameHour,
  (h) => dayNight.setTimeOfDay(h),
  () => renderer.domElement.requestPointerLock()
);

// Minimal first-person test controller
let yaw = 0;
let pitch = 0;
let velocityY = 0;
let debugVisible = false;
let f2Visible = false;
const keys = new Set<string>();

function openBuildingModal(id: string, name: string, district: string): void {
  document.exitPointerLock();
  const rent = district === 'rich_district' ? 420 : district === 'downtown' ? 260 : 120;
  const risk = district === 'police_city_hall' ? 'Extreme' : district === 'downtown' ? 'High' : 'Moderate';
  bldgModalEl.innerHTML = `
    <div class="modal-header">
      <h2>${name}</h2>
      <button class="btn" id="close-bldg-btn">Close [Esc]</button>
    </div>
    <div style="font-size:13px;line-height:1.7;">
      <div><strong>District:</strong> ${district}</div>
      <div><strong>Owner:</strong> Harlow Bay Realty Trust</div>
      <div><strong>Weekly Rent:</strong> $${rent}</div>
      <div><strong>Police Heat Risk:</strong> ${risk}</div>
    </div>
    <div class="row-actions">
      <button class="btn btn-primary" id="bldg-wp-btn">Set Waypoint Here</button>
    </div>
  `;
  bldgBackdropEl.classList.add('open');
  bldgModalEl.querySelector('#close-bldg-btn')?.addEventListener('click', () => {
    bldgBackdropEl.classList.remove('open');
    renderer.domElement.requestPointerLock();
  });
  bldgModalEl.querySelector('#bldg-wp-btn')?.addEventListener('click', () => {
    const hit = interactionRay.getCurrentHit();
    if (hit) {
      eventBus.emit('WAYPOINT_SET', {
        position: { x: hit.object.position.x, z: hit.object.position.z },
        label: name,
        path: []
      });
    }
    bldgBackdropEl.classList.remove('open');
    renderer.domElement.requestPointerLock();
  });
  eventBus.emit('BUILDING_INSPECT', {
    id,
    name,
    district: district as MapConfig['districts'][number]['id'],
    owner: 'Harlow Bay Realty Trust',
    rent,
    risk
  });
}

function triggerPrimaryInteraction(): void {
  const activeInt = interiorManager.getActiveInterior();
  if (activeInt) {
    const hit = interactionRay.getCurrentHit();
    if (hit?.kind === 'prop') {
      if (hit.id === 'cellar_supplier') {
        brewingUI.openShop();
        return;
      }
      if (brewingUI.openStation(hit.id)) {
        return;
      }
    }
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
    return;
  }

  const nearbyPoi = interiorManager.findNearestPoi(camera.position.x, camera.position.z, mapConfig.pois);
  if (nearbyPoi) {
    eventBus.emit('DOOR_OPEN', { poi: nearbyPoi });
    interiorManager.enterPoi(nearbyPoi, mapGen.rootGroup, camera.position, yaw);
    return;
  }

  const hit = interactionRay.getCurrentHit();
  if (hit?.kind === 'poi' && hit.poi) {
    eventBus.emit('POI_CLICK', { poi: hit.poi });
    eventBus.emit('WAYPOINT_SET', {
      position: { x: hit.poi.position.x, z: hit.poi.position.z },
      label: hit.poi.name,
      path: []
    });
  } else if (hit?.kind === 'building') {
    openBuildingModal(hit.id, hit.name, hit.district);
  }
}

renderer.domElement.addEventListener('click', () => {
  if (worldMap.isOpen() || bldgBackdropEl.classList.contains('open') || brewingUI.isModalOpen()) return;
  if (document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock();
  } else {
    triggerPrimaryInteraction();
  }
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
  if (e.code === 'Escape' && brewingUI.isModalOpen()) {
    brewingUI.closeModal();
  } else if (e.code === 'Escape' && bldgBackdropEl.classList.contains('open')) {
    bldgBackdropEl.classList.remove('open');
  } else if (e.code === 'F1') {
    e.preventDefault();
    debugVisible = !debugVisible;
    debugPanel.style.display = debugVisible ? 'block' : 'none';
    colliderWireframes.visible = debugVisible;
    patrolDebugOverlay.visible = debugVisible;
    if (navDebugPoints) navDebugPoints.visible = debugVisible;
  } else if (e.code === 'F2') {
    e.preventDefault();
    f2Visible = !f2Visible;
    f2Panel.style.display = f2Visible ? 'block' : 'none';
  } else if (e.code === 'F3') {
    e.preventDefault();
    brewingUI.toggleF3Debug();
  } else if (e.code === 'F4') {
    e.preventDefault();
    mapGen.loadAllChunks = !mapGen.loadAllChunks;
  } else if (e.code === 'KeyB' && !brewingUI.isModalOpen()) {
    brewingUI.openShop();
  } else if (e.code === 'KeyE' && !brewingUI.isModalOpen()) {
    triggerPrimaryInteraction();
  } else if (e.code === 'KeyM' && !brewingUI.isModalOpen()) {
    const nextOpen = !worldMap.isOpen();
    if (nextOpen) document.exitPointerLock();
    worldMap.setOpen(nextOpen);
  } else if (e.code === 'KeyT') {
    dayNight.setTimeOfDay(dayNight.gameHour + 2);
    brewingManager.update(120);
    brewingUI.refresh();
  } else if (e.code === 'KeyR') {
    dayNight.setRainEnabled(!dayNight.getWeatherState().rainEnabled);
  } else if (e.code === 'KeyG') {
    const w = dayNight.getWeatherState();
    dayNight.setFogEnabled(true, w.fogDensity > 0.008 ? 0.0042 : 0.015);
  } else if (e.code === 'KeyQ') {
    postFx.cycleQuality();
  }
});

document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  postFx.resize(window.innerWidth, window.innerHeight);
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

  // Advance brewing stations using the in-game clock (realSecondsPerGameHour -> 60 in-game minutes)
  const deltaGameMinutes = (dt / Math.max(1, mapConfig.dayNight.realSecondsPerGameHour)) * 60;
  brewingManager.update(deltaGameMinutes);
  if (brewingUI.isModalOpen()) {
    brewingUI.refresh();
  }

  let activeChunks = 0;
  if (activeInt) {
    // Exterior world is paused & unloaded while inside an interior
    const hit = !brewingUI.isModalOpen()
      ? interactionRay.update(camera, activeInt.scene.children)
      : null;
    if (hit?.kind === 'prop') {
      const st = brewingManager.getStation(hit.id);
      if (st) {
        hoverTooltipEl.style.display = 'block';
        hoverTooltipEl.textContent = `[E] ${st.def.name} • ${st.state}${st.state === 'Running' ? ` (${st.getRemainingMinutes()}m)` : ''}`;
      } else {
        hoverTooltipEl.style.display = 'block';
        hoverTooltipEl.textContent = `[E] ${hit.name}: ${hit.typeLabel}`;
      }
    } else {
      hoverTooltipEl.style.display = 'none';
    }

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
    postFx.render(activeInt.scene, camera, now / 1000);
  } else {
    activeChunks = mapGen.updateStreaming(camera.position.x, camera.position.z, 5, camera);
    dayNight.update(dt, camera.position.x, camera.position.z);
    mapGen.terrain.updateWater(now / 1000);
    mapGen.props.updateTrain(dt);
    mapGen.props.updateLife(dt, now / 1000);
    policePatrols.update(dt);

    const curDist = findDistrictAt(mapGen.districts, camera.position.x, camera.position.z);
    if (curDist) worldMap.discoverDistrict(curDist.id);

    if (worldMap.isOpen()) {
      worldMap.render(camera.position.x, camera.position.z, yaw);
      hoverTooltipEl.style.display = 'none';
    } else {
      minimap.render(camera.position.x, camera.position.z, yaw);
      const hit = interactionRay.update(camera, mapGen.rootGroup.children);
      if (hit) {
        hoverTooltipEl.style.display = 'block';
        hoverTooltipEl.textContent = `${hit.name}: ${hit.typeLabel} (${hit.district})`;
      } else {
        hoverTooltipEl.style.display = 'none';
      }
    }

    if (activeWaypointPos) {
      const distWp = Math.round(Math.hypot(activeWaypointPos.x - camera.position.x, activeWaypointPos.z - camera.position.z));
      waypointHudEl.style.display = 'block';
      waypointHudEl.textContent = `Waypoint: ${activeWaypointLabel} (${distWp}m)`;
    }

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
    postFx.render(scene, camera, now / 1000);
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
    const hit = interactionRay.getCurrentHit();
    rayEl.textContent = hit ? `Raycast: ${hit.name} [${hit.id}] (${hit.distance.toFixed(1)}m)` : 'Raycast: None';
    timeEl.textContent = `Time: ${dayNight.getFormattedTime()} | Rain: ${w.rainEnabled ? 'ON' : 'OFF'} | FX: ${postFx.getQuality()}`;
    districtEl.textContent = activeInt
      ? `Interior: ${activeInt.poi.name} (Exterior Paused)`
      : `District: ${d?.name ?? 'Open Water / Border'}`;
    coordsEl.textContent = `Pos: ${camera.position.x.toFixed(1)}, ${camera.position.y.toFixed(1)}, ${camera.position.z.toFixed(1)}`;
    chunksEl.textContent = `Active Chunks: ${activeChunks} / ${mapGen.chunks.size}`;
  }

  if (f2Visible) {
    let meshCount = 0;
    let instCount = 0;
    let instTotal = 0;
    let lightCount = 0;
    scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) {
        instCount++;
        instTotal += o.count;
      } else if (o instanceof THREE.Mesh) {
        meshCount++;
      } else if (o instanceof THREE.Light) {
        lightCount++;
      }
    });
    const terrainH = mapGen.terrain.getHeightAt(camera.position.x, camera.position.z);
    const fogD =
      scene.fog instanceof THREE.Fog
        ? `${scene.fog.near}..${scene.fog.far}`
        : scene.fog instanceof THREE.FogExp2
          ? scene.fog.density.toFixed(4)
          : 'none';
    const { calls, triangles } = renderer.info.render;
    f2Body.innerHTML = `
      <div>Cam: (${camera.position.x.toFixed(1)}, ${camera.position.y.toFixed(1)}, ${camera.position.z.toFixed(1)}) near=${camera.near} far=${camera.far} fov=${camera.fov}</div>
      <div>TerrainH: ${terrainH.toFixed(2)} | Chunks: ${activeChunks}/${mapGen.chunks.size}</div>
      <div>Meshes: ${meshCount} | Instanced: ${instCount} (${instTotal} instances)</div>
      <div>Calls: ${calls} | Tris: ${triangles} | Lights: ${lightCount} | Fog: ${fogD}</div>
      <div>map.json: ${mapConfig.districts.length} districts, ${mapConfig.roads.length} roads, ${mapConfig.buildingLots.length} lots (${mapGen.buildingColliders.length} total), ${mapConfig.pois.length} POIs</div>
    `;
  }
}

requestAnimationFrame(animate);
