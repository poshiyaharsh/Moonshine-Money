import * as THREE from 'three';
import type { District } from './District';
import type { SeededRandom } from './Random';
import type { AABB, BuildingLotConfig, RoofType } from './types';

export type GltfModelHook = (lot: BuildingLotConfig) => THREE.Object3D | null;

export interface GeneratedBuilding {
  lotId: string;
  lod: THREE.LOD;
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
  private awningMat = new THREE.MeshStandardMaterial({ color: 0x5c1f24, roughness: 0.85 });
  private ironDoorMat = new THREE.MeshStandardMaterial({ color: 0x1e2024, metalness: 0.7, roughness: 0.5 });
  private neonPinkMat = new THREE.MeshBasicMaterial({ color: 0xff4fa3 });
  private neonGoldMat = new THREE.MeshBasicMaterial({ color: 0xffc857 });
  private neonCyanMat = new THREE.MeshBasicMaterial({ color: 0x4deeea });
  private windowMat: THREE.MeshStandardMaterial;
  private sharedWinGeo = new THREE.BoxGeometry(1.3, 1.5, 0.14);
  private sharedDoorGeo = new THREE.BoxGeometry(1.9, 2.6, 0.2);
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
    const lod = new THREE.LOD();
    lod.name = `Building_${lot.id}`;
    lod.position.set(lot.x, groundY, lot.z);
    lod.rotation.y = lot.rotationY ?? 0;

    // Allow external GLTF swap if a hook is registered
    const hook = this.modelHooks.get(lot.id);
    const customModel = hook ? hook(lot) : null;
    if (customModel) {
      lod.addLevel(customModel, 0);
    } else {
      const nearGroup = new THREE.Group();
      this.buildProceduralGeometry(nearGroup, lot, floors, totalHeight, roofType, facadeColor);
      lod.addLevel(nearGroup, 0);

      // LOD 1 (>= 95 units): single low-poly silhouette box (1 draw call, no shadows)
      const farMesh = new THREE.Mesh(
        new THREE.BoxGeometry(lot.width, totalHeight, lot.depth),
        this.getFacadeMaterial(facadeColor)
      );
      farMesh.position.y = totalHeight * 0.5;
      lod.addLevel(farMesh, 95);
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
      lod,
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

    // Instanced window grid on front (+Z) and back (-Z) facades (1 draw call per building)
    const cols = Math.max(2, Math.floor((lot.width - 2) / 3.8));
    const winPositions: Array<[number, number, number]> = [];

    for (let f = 0; f < floors; f++) {
      const wy = f * FLOOR_HEIGHT + FLOOR_HEIGHT * 0.55;
      for (let c = 0; c < cols; c++) {
        const wx = -((cols - 1) * 3.4) * 0.5 + c * 3.4;
        if (f === 0 && Math.abs(wx) < 1.8) continue;
        winPositions.push([wx, wy, lot.depth * 0.5 + 0.04]);
        winPositions.push([wx, wy, -lot.depth * 0.5 - 0.04]);
      }
    }

    if (winPositions.length > 0) {
      const winInst = new THREE.InstancedMesh(
        this.sharedWinGeo,
        this.windowMat,
        winPositions.length
      );
      const dummy = new THREE.Object3D();
      for (let i = 0; i < winPositions.length; i++) {
        const [wx, wy, wz] = winPositions[i];
        dummy.position.set(wx, wy, wz);
        dummy.updateMatrix();
        winInst.setMatrixAt(i, dummy.matrix);
      }
      winInst.instanceMatrix.needsUpdate = true;
      group.add(winInst);
    }

    // Door placement
    const doorSide = lot.doorSide ?? 'south';
    const isSpeakeasyAlley =
      lot.district === 'downtown' &&
      (lot.id === 'lot_dt_5' || lot.id === 'lot_dt_10' || lot.id === 'lot_dt_11');
    const door = new THREE.Mesh(
      this.sharedDoorGeo,
      isSpeakeasyAlley ? this.ironDoorMat : this.doorMat
    );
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

    if (lot.district === 'downtown') {
      this.addDowntownDetails(group, lot, totalHeight, doorSide, isSpeakeasyAlley);
    }
  }

  private addDowntownDetails(
    group: THREE.Group,
    lot: BuildingLotConfig,
    totalHeight: number,
    doorSide: 'north' | 'south' | 'east' | 'west',
    isSpeakeasyAlley: boolean
  ): void {
    // Hidden speakeasy peephole slit on alley iron doors
    if (isSpeakeasyAlley) {
      const peephole = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.26), this.neonGoldMat);
      if (doorSide === 'west') {
        peephole.rotation.y = Math.PI / 2;
        peephole.position.set(-lot.width * 0.5 - 0.06, 1.75, 0);
      } else if (doorSide === 'east') {
        peephole.rotation.y = Math.PI / 2;
        peephole.position.set(lot.width * 0.5 + 0.06, 1.75, 0);
      } else {
        peephole.position.set(0, 1.75, lot.depth * 0.5 + 0.06);
      }
      group.add(peephole);
    } else if (doorSide === 'south') {
      // Ground-floor storefront awning
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(lot.width * 0.65, 9), 0.35, 1.6),
        this.awningMat
      );
      awning.position.set(0, 3.05, lot.depth * 0.5 + 0.8);
      awning.rotation.x = 0.22;
      group.add(awning);
    }

    // Neon-style 1920s jazz club marquee & vertical blade signs (shared MeshBasicMaterial, 0 extra lights)
    if (lot.id === 'lot_dt_2' || lot.id === 'lot_dt_5' || lot.id === 'lot_dt_12') {
      const primaryNeon = lot.id === 'lot_dt_12' ? this.neonCyanMat : this.neonPinkMat;
      const signGroup = new THREE.Group();
      const signZ = lot.depth * 0.5 + 0.65;
      const signY = Math.min(totalHeight - 1.5, 7.5);

      const backing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.6, 0.35), this.ironDoorMat);
      const barLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.4, 0.42), primaryNeon);
      barLeft.position.x = -0.45;
      const barRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.4, 0.42), primaryNeon);
      barRight.position.x = 0.45;
      const coreStrip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.8, 0.44), this.neonGoldMat);

      signGroup.add(backing, barLeft, barRight, coreStrip);
      signGroup.position.set(lot.width * 0.28, signY, signZ);
      group.add(signGroup);
    }
  }
}
