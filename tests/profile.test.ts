import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import mapJson from '../src/data/map.json';
import { MapGenerator } from '../src/world/MapGenerator';
import type { MapConfig } from '../src/world/types';

function measureSceneStats(root: THREE.Object3D) {
  let visibleMeshes = 0;
  let instancedMeshes = 0;
  let totalInstances = 0;
  let triangles = 0;
  const materials = new Set<THREE.Material>();

  const visit = (obj: THREE.Object3D, parentVisible: boolean) => {
    const isVisible = parentVisible && obj.visible;
    if (!isVisible) return;

    if (obj instanceof THREE.InstancedMesh) {
      instancedMeshes++;
      visibleMeshes++;
      totalInstances += obj.count;
      const idxCount = obj.geometry.index ? obj.geometry.index.count : obj.geometry.attributes.position.count;
      triangles += Math.round((idxCount / 3) * obj.count);
      if (Array.isArray(obj.material)) obj.material.forEach((m) => materials.add(m));
      else materials.add(obj.material);
    } else if (obj instanceof THREE.Mesh) {
      visibleMeshes++;
      const idxCount = obj.geometry.index ? obj.geometry.index.count : obj.geometry.attributes.position.count;
      triangles += Math.round(idxCount / 3);
      if (Array.isArray(obj.material)) obj.material.forEach((m) => materials.add(m));
      else materials.add(obj.material);
    }

    for (const child of obj.children) {
      visit(child, isVisible);
    }
  };

  visit(root, true);
  return { visibleMeshes, instancedMeshes, totalInstances, triangles, uniqueMaterials: materials.size };
}

describe('Harlow Bay Performance Profile', () => {
  it('measures visible draw calls, materials, triangles, and streaming CPU time', () => {
    const config = mapJson as MapConfig;
    const mapGen = new MapGenerator(config);
    const cam = new THREE.PerspectiveCamera(72, 16 / 9, 0.1, 450);
    cam.position.set(-70, 2.2, 60);
    const activeChunks = mapGen.updateStreaming(-70, 60, 3, cam);

    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      mapGen.updateStreaming(-70, 60, 3, cam);
    }
    const streamingMs = performance.now() - t0;

    const stats = measureSceneStats(mapGen.rootGroup);
    console.log('[PROFILE]', {
      buildings: mapGen.buildingColliders.length,
      props: mapGen.props.totalPropCount,
      lamps: mapGen.props.lampCount,
      activeChunks,
      streaming1000FramesMs: Number(streamingMs.toFixed(2)),
      ...stats
    });
    expect(mapGen.buildingColliders.length).toBeGreaterThanOrEqual(250);
    expect(mapGen.props.totalPropCount).toBeGreaterThanOrEqual(600);
    expect(mapGen.props.lampCount).toBeGreaterThanOrEqual(150);
    expect(stats.visibleMeshes).toBeGreaterThan(0);
  });
});
