import * as THREE from 'three';
import type { District } from './District';
import type { SeededRandom } from './Random';
import type { AABB, BuildingLotConfig, RoofType } from './types';

export type GltfModelHook = (lot: BuildingLotConfig) => THREE.Object3D | null;

export interface GeneratedBuilding {
  lotId: string;
  group: THREE.Group;
  collider: AABB;
  windowMaterial: THREE.MeshStandardMaterial;
}

const FLOOR_HEIGHT = 3.2;

/**
 * Procedural low-poly building generator with shared material caching and GLTF swap hooks.
 */
export class BuildingGenerator {
  private facadeCache = new Map<string, THREE.MeshStandardMaterial>();
  private roofMat = new THREE.MeshStandardMaterial({ color: 0x2e2926, roughness: 0.9 });
  private trimMat = new THREE.MeshStandardMaterial({ color: 0xc2b59b, roughness: 0.75 });
  private doorMat = new THREE.MeshStandardMaterial({ color: 0x3b2414, roughness: 0.85 });
  private windowMat: THREE.MeshStandardMaterial;
  private modelHooks = new Map<string, GltfModelHook>();

  /**
   * Creates a BuildingGenerator with shared materials.
   */
  constructor() {
    this.windowMat = new THREE.MeshStandardMaterial({
      color: 0x3a3228,
      emissive: 0xffb84d,
      emissiveIntensity: 0.75,
      roughness: 0.35
    });
  }

  /**
   * Returns the shared window material so DayNight can modulate its emissive intensity.
   */
  getWindowMaterial(): THREE.MeshStandardMaterial {
    return this.windowMat;
  }

  /**
   * Registers an optional GLTF/custom model hook to replace a procedural building by lot id.
   */
  registerModelHook(lotId: string, hook: GltfModelHook): void {
    this.modelHooks.set(lotId, hook);
  }

  /**
   * Generates a procedural building mesh group and its AABB collider from a lot config.
   */
  generate(
    lot: BuildingLotConfig,
    district: District | undefined,
    rng: SeededRandom,
    groundY: number
  ): GeneratedBuilding {
    const floors =
      lot.floors ??
      (district
        ? rng.int(district.style.minFloors, district.style.maxFloors)
        : rng.int(2, 4));

    const roofType: RoofType =
      lot.roofType ??
      (district ? rng.pick(district.style.roofTypes) : 'flat');

    const facadeColor =
      lot.facadeColor ??
      (district ? rng.pick(district.style.facadeColors) : '#7c5d4c');

    const totalHeight = floors * FLOOR_HEIGHT;
    const group = new THREE.Group();
    group.name = `Building_${lot.id}`;
    group.position.set(lot.x, groundY, lot.z);
    group.rotation.y = lot.rotationY ?? 0;

    // Allow external GLTF swap if a hook is registered
    const hook = this.modelHooks.get(lot.id);
    const customModel = hook ? hook(lot) : null;
    if (customModel) {
      group.add(customModel);
    } else {
      this.buildProceduralGeometry(group, lot, floors, totalHeight, roofType, facadeColor);
    }

    const collider: AABB = {
      id: `bldg_${lot.id}`,
      minX: lot.x - lot.width * 0.5,
      maxX: lot.x + lot.width * 0.5,
      minY: groundY,
      maxY: groundY + totalHeight + 2,
      minZ: lot.z - lot.depth * 0.5,
      maxZ: lot.z + lot.depth * 0.5
    };

    return {
      lotId: lot.id,
      group,
      collider,
      windowMaterial: this.windowMat
    };
  }

  private getFacadeMaterial(hex: string): THREE.MeshStandardMaterial {
    let mat = this.facadeCache.get(hex);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.88 });
      this.facadeCache.set(hex, mat);
    }
    return mat;
  }

  private buildProceduralGeometry(
    group: THREE.Group,
    lot: BuildingLotConfig,
    floors: number,
    totalHeight: number,
    roofType: RoofType,
    facadeColor: string
  ): void {
    const facadeMat = this.getFacadeMaterial(facadeColor);

    // Main building mass
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(lot.width, totalHeight, lot.depth),
      facadeMat
    );
    body.position.y = totalHeight * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Roof styles
    if (roofType === 'flat') {
      const parapet = new THREE.Mesh(
        new THREE.BoxGeometry(lot.width + 0.5, 0.55, lot.depth + 0.5),
        this.trimMat
      );
      parapet.position.y = totalHeight + 0.25;
      parapet.castShadow = true;
      group.add(parapet);
    } else if (roofType === 'gabled') {
      const roofH = Math.min(4.2, Math.max(2.2, lot.depth * 0.24));
      const prismGeo = new THREE.ConeGeometry(
        Math.max(lot.width, lot.depth) * 0.72,
        roofH,
        4
      );
      prismGeo.rotateY(Math.PI / 4);
      const roof = new THREE.Mesh(prismGeo, this.roofMat);
      roof.position.y = totalHeight + roofH * 0.5;
      roof.scale.set(
        lot.width / Math.max(lot.width, lot.depth),
        1,
        lot.depth / Math.max(lot.width, lot.depth)
      );
      roof.castShadow = true;
      group.add(roof);
    } else {
      // Art Deco stepped crown
      const tier1 = new THREE.Mesh(
        new THREE.BoxGeometry(lot.width * 0.78, 1.8, lot.depth * 0.78),
        this.trimMat
      );
      tier1.position.y = totalHeight + 0.9;
      tier1.castShadow = true;
      const tier2 = new THREE.Mesh(
        new THREE.BoxGeometry(lot.width * 0.45, 2.0, lot.depth * 0.45),
        facadeMat
      );
      tier2.position.y = totalHeight + 2.8;
      tier2.castShadow = true;
      group.add(tier1, tier2);
    }

    // Window grid on front (+Z) and back (-Z) facades
    const cols = Math.max(2, Math.floor((lot.width - 2) / 3.8));
    const winGeo = new THREE.BoxGeometry(1.3, 1.5, 0.14);

    for (let f = 0; f < floors; f++) {
      const wy = f * FLOOR_HEIGHT + FLOOR_HEIGHT * 0.55;
      for (let c = 0; c < cols; c++) {
        const wx = -((cols - 1) * 3.4) * 0.5 + c * 3.4;
        // Skip ground floor center where door sits
        if (f === 0 && Math.abs(wx) < 1.8) continue;

        const frontWin = new THREE.Mesh(winGeo, this.windowMat);
        frontWin.position.set(wx, wy, lot.depth * 0.5 + 0.04);
        group.add(frontWin);

        const backWin = new THREE.Mesh(winGeo, this.windowMat);
        backWin.position.set(wx, wy, -lot.depth * 0.5 - 0.04);
        group.add(backWin);
      }
    }

    // Door placement
    const doorSide = lot.doorSide ?? 'south';
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.6, 0.2), this.doorMat);
    if (doorSide === 'south') {
      door.position.set(0, 1.3, lot.depth * 0.5 + 0.05);
    } else if (doorSide === 'north') {
      door.position.set(0, 1.3, -lot.depth * 0.5 - 0.05);
    } else if (doorSide === 'east') {
      door.rotation.y = Math.PI / 2;
      door.position.set(lot.width * 0.5 + 0.05, 1.3, 0);
    } else {
      door.rotation.y = Math.PI / 2;
      door.position.set(-lot.width * 0.5 - 0.05, 1.3, 0);
    }
    group.add(door);
  }
}
