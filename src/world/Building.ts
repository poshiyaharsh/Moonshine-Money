import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { District } from './District';
import type { ProceduralTextureSet, TexturePair } from './ProceduralTextures';
import type { SeededRandom } from './Random';
import type { AABB, BuildingLotConfig, DistrictId, RoofType } from './types';

export type GltfModelHook = (lot: BuildingLotConfig) => THREE.Object3D | null;

export interface GeneratedBuilding {
  lotId: string;
  lod: THREE.LOD;
  collider: AABB;
  windowMaterial: THREE.MeshStandardMaterial;
}

const FLOOR_HEIGHT = 3.2;

function makeBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  grimeBottom = false
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  geo.translate(x, y, z);

  // Add vertex colors for subtle bottom-to-top dirt/grime variation
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const vy = pos.getY(i);
    const shade = grimeBottom ? THREE.MathUtils.clamp(0.68 + vy * 0.08, 0.68, 1.0) : 0.94;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Procedural modular building generator with district kits, procedural textures,
 * vertex-color grime, merged geometries, instanced windows, LOD, and GLTF swap hooks.
 */
export class BuildingGenerator {
  private facadeCache = new Map<string, THREE.MeshStandardMaterial>();
  private accentMat: THREE.MeshStandardMaterial;
  private neonPinkMat = new THREE.MeshBasicMaterial({ color: 0xff4fa3 });
  private neonGoldMat = new THREE.MeshBasicMaterial({ color: 0xffc857 });
  private neonCyanMat = new THREE.MeshBasicMaterial({ color: 0x4deeea });
  private windowMat: THREE.MeshStandardMaterial;
  private sharedWinGeo = new THREE.BoxGeometry(1.25, 1.45, 0.14);
  private modelHooks = new Map<string, GltfModelHook>();

  /**
   * Creates a BuildingGenerator with shared procedural textures and materials.
   */
  constructor(private readonly textures?: ProceduralTextureSet) {
    this.windowMat = new THREE.MeshStandardMaterial({
      color: 0x3a3228,
      emissive: 0xffb84d,
      emissiveIntensity: 0.75,
      roughness: 0.35
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: 0x3b2c22,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.25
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
   * Generates a procedural LOD building and its AABB collider from a lot config.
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
    lod.userData.interactMeta = {
      kind: 'building',
      id: lot.id,
      name: `${lot.id.replace(/_/g, ' ').toUpperCase()}`,
      typeLabel: `${roofType.replace('_', ' ')} (${floors}F)`,
      district: lot.district
    };

    const hook = this.modelHooks.get(lot.id);
    const customModel = hook ? hook(lot) : null;
    if (customModel) {
      lod.addLevel(customModel, 0);
    } else {
      const nearGroup = new THREE.Group();
      this.buildModularKit(nearGroup, lot, floors, totalHeight, roofType, facadeColor, rng);
      lod.addLevel(nearGroup, 0);

      // LOD 1 (>= 95 units): single low-poly silhouette box
      const farMesh = new THREE.Mesh(
        new THREE.BoxGeometry(lot.width, totalHeight, lot.depth),
        this.getFacadeMaterial(facadeColor, lot.district)
      );
      farMesh.position.y = totalHeight * 0.5;
      lod.addLevel(farMesh, 95);
    }

    const collider: AABB = {
      id: `bldg_${lot.id}`,
      minX: lot.x - lot.width * 0.5,
      maxX: lot.x + lot.width * 0.5,
      minY: groundY,
      maxY: groundY + totalHeight + 2.5,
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

  private getTextureForDistrict(districtId: DistrictId): TexturePair | undefined {
    if (!this.textures) return undefined;
    if (districtId === 'downtown' || districtId === 'working_class') return this.textures.brick;
    if (districtId === 'rich_district') return this.textures.plaster;
    if (districtId === 'police_city_hall') return this.textures.stone;
    return this.textures.wood;
  }

  private getFacadeMaterial(hex: string, districtId: DistrictId): THREE.MeshStandardMaterial {
    const key = `${districtId}_${hex}`;
    let mat = this.facadeCache.get(key);
    if (!mat) {
      const tex = this.getTextureForDistrict(districtId);
      mat = new THREE.MeshStandardMaterial({
        color: hex,
        map: tex?.map ?? null,
        bumpMap: tex?.bumpMap ?? null,
        bumpScale: tex ? 0.08 : 0,
        vertexColors: true,
        roughness: 0.88
      });
      this.facadeCache.set(key, mat);
    }
    return mat;
  }

  private buildModularKit(
    group: THREE.Group,
    lot: BuildingLotConfig,
    floors: number,
    totalHeight: number,
    roofType: RoofType,
    facadeColor: string,
    rng: SeededRandom
  ): void {
    const bodyParts: THREE.BufferGeometry[] = [];
    const accentParts: THREE.BufferGeometry[] = [];

    // 1. Stone/brick base plinth + main shaft
    bodyParts.push(makeBox(lot.width + 0.35, 0.75, lot.depth + 0.35, 0, 0.375, 0, true));
    bodyParts.push(makeBox(lot.width, totalHeight, lot.depth, 0, totalHeight * 0.5, 0, true));

    // 2. Cornice & roof kit
    if (roofType === 'flat') {
      bodyParts.push(
        makeBox(lot.width + 0.65, 0.55, lot.depth + 0.65, 0, totalHeight + 0.25, 0)
      );
    } else if (roofType === 'gabled') {
      const roofH = Math.min(4.0, Math.max(2.0, lot.depth * 0.22));
      const cone = new THREE.ConeGeometry(
        Math.max(lot.width, lot.depth) * 0.72,
        roofH,
        4
      ).toNonIndexed();
      cone.rotateY(Math.PI / 4);
      cone.scale(
        lot.width / Math.max(lot.width, lot.depth),
        1,
        lot.depth / Math.max(lot.width, lot.depth)
      );
      cone.translate(0, totalHeight + roofH * 0.5, 0);
      const pos = cone.attributes.position as THREE.BufferAttribute;
      const cols = new Float32Array(pos.count * 3).fill(0.55);
      cone.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      bodyParts.push(cone);
    } else {
      // Art Deco stepped crown
      bodyParts.push(
        makeBox(lot.width * 0.8, 1.8, lot.depth * 0.8, 0, totalHeight + 0.9, 0)
      );
      bodyParts.push(
        makeBox(lot.width * 0.48, 2.1, lot.depth * 0.48, 0, totalHeight + 2.85, 0)
      );
    }

    // 3. Chimney or rooftop water tank on select buildings
    if (rng.chance(0.55)) {
      bodyParts.push(
        makeBox(1.0, 2.2, 1.0, lot.width * 0.25, totalHeight + 1.1, -lot.depth * 0.22)
      );
    }
    if (
      (lot.district === 'working_class' || lot.district === 'downtown' || lot.district === 'harbor') &&
      floors >= 3 &&
      rng.chance(0.35)
    ) {
      // Wooden rooftop water tank on stilts
      accentParts.push(
        makeBox(1.8, 1.6, 1.8, -lot.width * 0.25, totalHeight + 1.6, 0)
      );
      accentParts.push(
        makeBox(1.4, 0.9, 1.4, -lot.width * 0.25, totalHeight + 0.45, 0)
      );
    }

    // 4. Fire escapes on 3+ floor tenements & downtown buildings
    if ((lot.district === 'downtown' || lot.district === 'working_class') && floors >= 3 && rng.chance(0.5)) {
      for (let f = 1; f < floors; f++) {
        const fy = f * FLOOR_HEIGHT + 0.2;
        accentParts.push(makeBox(3.4, 0.16, 1.1, 0, fy, lot.depth * 0.5 + 0.55));
      }
    }

    // 5. Window sills + instanced window panes
    const cols = Math.max(2, Math.floor((lot.width - 2) / 3.8));
    const winPositions: Array<[number, number, number]> = [];

    for (let f = 0; f < floors; f++) {
      const wy = f * FLOOR_HEIGHT + FLOOR_HEIGHT * 0.55;
      for (let c = 0; c < cols; c++) {
        const wx = -((cols - 1) * 3.4) * 0.5 + c * 3.4;
        if (f === 0 && Math.abs(wx) < 1.8) continue;

        winPositions.push([wx, wy, lot.depth * 0.5 + 0.04]);
        winPositions.push([wx, wy, -lot.depth * 0.5 - 0.04]);
        // Window sills
        bodyParts.push(makeBox(1.45, 0.16, 0.26, wx, wy - 0.78, lot.depth * 0.5 + 0.08));
        bodyParts.push(makeBox(1.45, 0.16, 0.26, wx, wy - 0.78, -lot.depth * 0.5 - 0.08));
      }
    }

    // 6. Door + Stoop steps
    const doorSide = lot.doorSide ?? 'south';
    if (doorSide === 'south') {
      accentParts.push(makeBox(1.9, 2.6, 0.2, 0, 1.35, lot.depth * 0.5 + 0.06));
      bodyParts.push(makeBox(2.4, 0.35, 0.9, 0, 0.175, lot.depth * 0.5 + 0.45, true));
    } else if (doorSide === 'north') {
      accentParts.push(makeBox(1.9, 2.6, 0.2, 0, 1.35, -lot.depth * 0.5 - 0.06));
      bodyParts.push(makeBox(2.4, 0.35, 0.9, 0, 0.175, -lot.depth * 0.5 - 0.45, true));
    } else if (doorSide === 'east') {
      accentParts.push(makeBox(0.2, 2.6, 1.9, lot.width * 0.5 + 0.06, 1.35, 0));
    } else {
      accentParts.push(makeBox(0.2, 2.6, 1.9, -lot.width * 0.5 - 0.06, 1.35, 0));
    }

    // 7. Downtown awnings & neon jazz signs
    if (lot.district === 'downtown') {
      if (doorSide === 'south') {
        accentParts.push(
          makeBox(Math.min(lot.width * 0.65, 8.5), 0.35, 1.5, 0, 3.0, lot.depth * 0.5 + 0.75)
        );
      }
      if (lot.id === 'lot_dt_2' || lot.id === 'lot_dt_5' || lot.id === 'lot_dt_12') {
        const primaryNeon = lot.id === 'lot_dt_12' ? this.neonCyanMat : this.neonPinkMat;
        const signGroup = new THREE.Group();
        const signZ = lot.depth * 0.5 + 0.65;
        const signY = Math.min(totalHeight - 1.5, 7.5);
        const backing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.6, 0.35), this.accentMat);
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

    // Merge body & accent geometries into 2 draw calls
    const mergedBody = mergeGeometries(bodyParts, false);
    if (mergedBody) {
      const bodyMesh = new THREE.Mesh(
        mergedBody,
        this.getFacadeMaterial(facadeColor, lot.district)
      );
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      group.add(bodyMesh);
    }
    bodyParts.forEach((g) => g.dispose());

    if (accentParts.length > 0) {
      const mergedAccents = mergeGeometries(accentParts, false);
      if (mergedAccents) {
        const accentMesh = new THREE.Mesh(mergedAccents, this.accentMat);
        accentMesh.castShadow = true;
        accentMesh.receiveShadow = true;
        group.add(accentMesh);
      }
      accentParts.forEach((g) => g.dispose());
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
      winInst.computeBoundingSphere();
      group.add(winInst);
    }
  }
}
