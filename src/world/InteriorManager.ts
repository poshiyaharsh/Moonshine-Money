import * as THREE from 'three';
import { SpatialColliderGrid } from './Colliders';
import type { AABB, PoiConfig, Vec3 } from './types';

export interface ActiveInterior {
  poi: PoiConfig;
  scene: THREE.Scene;
  colliders: SpatialColliderGrid;
  spawnPos: Vec3;
  trapdoorPos: Vec3;
}

/**
 * Manages loading/unloading small interior scenes (e.g. Home Cellar) when entering POI doors,
 * keeping the exterior world paused and hidden while inside.
 */
export class InteriorManager {
  private active: ActiveInterior | null = null;
  private savedExteriorPos = new THREE.Vector3();
  private savedExteriorYaw = 0;

  /**
   * Returns true if the player is currently inside an interior scene.
   */
  isInside(): boolean {
    return this.active !== null;
  }

  /**
   * Returns the currently loaded interior state, or null when in the exterior world.
   */
  getActiveInterior(): ActiveInterior | null {
    return this.active;
  }

  /**
   * Finds the nearest interactable POI within `maxDistance` of the player's (x, z).
   */
  findNearestPoi(
    playerX: number,
    playerZ: number,
    pois: readonly PoiConfig[],
    maxDistance = 6.5
  ): PoiConfig | null {
    let best: PoiConfig | null = null;
    let bestDist = maxDistance;

    for (const poi of pois) {
      if (!poi.interactable) continue;
      const d = Math.hypot(poi.position.x - playerX, poi.position.z - playerZ);
      if (d < bestDist) {
        bestDist = d;
        best = poi;
      }
    }
    return best;
  }

  /**
   * Saves exterior transform, hides/pauses exteriorGroup, and builds the interior scene.
   */
  enterPoi(
    poi: PoiConfig,
    exteriorGroup: THREE.Group,
    playerPos: THREE.Vector3,
    playerYaw: number
  ): ActiveInterior {
    this.savedExteriorPos.copy(playerPos);
    this.savedExteriorYaw = playerYaw;
    exteriorGroup.visible = false;

    const interior = this.buildCellarInterior(poi);
    this.active = interior;
    playerPos.set(interior.spawnPos.x, interior.spawnPos.y, interior.spawnPos.z);
    return interior;
  }

  /**
   * Unloads the active interior scene, restores exteriorGroup visibility, and returns saved exterior transform.
   */
  exitInterior(exteriorGroup: THREE.Group): { position: THREE.Vector3; yaw: number } | null {
    if (!this.active) return null;
    this.disposeScene(this.active.scene);
    this.active = null;
    exteriorGroup.visible = true;
    return {
      position: this.savedExteriorPos.clone(),
      yaw: this.savedExteriorYaw
    };
  }

  private buildCellarInterior(poi: PoiConfig): ActiveInterior {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x120c08);
    scene.fog = new THREE.FogExp2(0x120c08, 0.045);

    const ambient = new THREE.AmbientLight(0x523924, 0.7);
    scene.add(ambient);

    const bulbA = new THREE.PointLight(0xffb454, 16, 14);
    bulbA.position.set(-2.2, 3.0, 0);
    bulbA.castShadow = true;
    const bulbB = new THREE.PointLight(0xff9f3b, 14, 14);
    bulbB.position.set(2.4, 3.0, -1.0);
    bulbB.castShadow = true;
    scene.add(bulbA, bulbB);

    const brickMat = new THREE.MeshStandardMaterial({ color: 0x452d23, roughness: 0.94 });
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x2b221b, roughness: 0.95 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.88 });
    const copperMat = new THREE.MeshStandardMaterial({ color: 0xc27438, metalness: 0.75, roughness: 0.35 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x32363b, metalness: 0.6, roughness: 0.5 });
    const bottleMat = new THREE.MeshStandardMaterial({ color: 0x6b9464, roughness: 0.25 });

    // Room shell (12 x 10 x 3.6)
    const addBox = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
    };

    addBox(12, 0.2, 10, 0, -0.1, 0, floorMat);
    addBox(12, 0.2, 10, 0, 3.6, 0, floorMat);
    addBox(12, 3.6, 0.3, 0, 1.8, -5, brickMat);
    addBox(12, 3.6, 0.3, 0, 1.8, 5, brickMat);
    addBox(0.3, 3.6, 10, -6, 1.8, 0, brickMat);
    addBox(0.3, 3.6, 10, 6, 1.8, 0, brickMat);

    const boxes: AABB[] = [
      { id: 'wall_n', minX: -6, maxX: 6, minY: 0, maxY: 4, minZ: -5.3, maxZ: -4.85 },
      { id: 'wall_s', minX: -6, maxX: 6, minY: 0, maxY: 4, minZ: 4.85, maxZ: 5.3 },
      { id: 'wall_w', minX: -6.3, maxX: -5.85, minY: 0, maxY: 4, minZ: -5, maxZ: 5 },
      { id: 'wall_e', minX: 5.85, maxX: 6.3, minY: 0, maxY: 4, minZ: -5, maxZ: 5 }
    ];

    // Copper pot still + condenser (cellar_pot_still)
    const stillGroup = new THREE.Group();
    stillGroup.position.set(-3.4, 0, -3.2);
    stillGroup.userData.interactMeta = {
      kind: 'prop',
      id: 'cellar_pot_still',
      name: 'Copper Pot Still',
      typeLabel: 'Brewing Station',
      district: poi.district
    };
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.72, 1.15, 14), copperMat);
    pot.position.set(0, 0.575, 0);
    pot.castShadow = true;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.32, 0.85, 10), copperMat);
    neck.position.set(0, 1.55, 0);
    const condenser = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 10), ironMat);
    condenser.position.set(1.2, 0.45, 0);
    stillGroup.add(pot, neck, condenser);
    scene.add(stillGroup);
    boxes.push({ id: 'still', minX: -4.2, maxX: -1.8, minY: 0, maxY: 2.2, minZ: -4.0, maxZ: -2.4 });

    // Oak Mash Tub (west wall)
    const mashGroup = new THREE.Group();
    mashGroup.position.set(-4.5, 0, 0.2);
    mashGroup.userData.interactMeta = {
      kind: 'prop',
      id: 'cellar_mash_tub',
      name: 'Oak Mash Tub',
      typeLabel: 'Brewing Station',
      district: poi.district
    };
    const mashTub = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.62, 0.95, 14), woodMat);
    mashTub.position.y = 0.475;
    mashTub.castShadow = true;
    mashGroup.add(mashTub);
    scene.add(mashGroup);
    boxes.push({ id: 'mash_tub', minX: -5.3, maxX: -3.7, minY: 0, maxY: 1.2, minZ: -0.6, maxZ: 1.0 });

    // Fermenter Vat (north-west)
    const fermGroup = new THREE.Group();
    fermGroup.position.set(-4.5, 0, -1.5);
    fermGroup.userData.interactMeta = {
      kind: 'prop',
      id: 'cellar_fermenter',
      name: 'Fermenter Vat',
      typeLabel: 'Brewing Station',
      district: poi.district
    };
    const vat = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 1.35, 14), woodMat);
    vat.position.y = 0.675;
    vat.castShadow = true;
    fermGroup.add(vat);
    scene.add(fermGroup);
    boxes.push({ id: 'fermenter', minX: -5.2, maxX: -3.8, minY: 0, maxY: 1.5, minZ: -2.2, maxZ: -0.8 });

    // Oak Barrel Rack along the back-right wall (cellar_barrel_rack)
    const rackGroup = new THREE.Group();
    rackGroup.position.set(2.0, 0, -3.7);
    rackGroup.userData.interactMeta = {
      kind: 'prop',
      id: 'cellar_barrel_rack',
      name: 'Oak Barrel Rack',
      typeLabel: 'Aging Station',
      district: poi.district
    };
    for (let i = -1; i <= 1; i++) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 12), woodMat);
      barrel.position.set(i * 1.45, 0.55, 0);
      barrel.castShadow = true;
      rackGroup.add(barrel);
    }
    scene.add(rackGroup);
    boxes.push({ id: 'barrel_rack', minX: 0.0, maxX: 4.0, minY: 0, maxY: 1.2, minZ: -4.2, maxZ: -3.2 });

    // Bottling Table (east-south)
    const bottleTable = new THREE.Group();
    bottleTable.position.set(4.5, 0, 1.8);
    bottleTable.userData.interactMeta = {
      kind: 'prop',
      id: 'cellar_bottling_table',
      name: 'Bottling Table',
      typeLabel: 'Brewing Station',
      district: poi.district
    };
    const btMesh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.88, 1.8), woodMat);
    btMesh.position.y = 0.44;
    btMesh.castShadow = true;
    bottleTable.add(btMesh);
    scene.add(bottleTable);
    boxes.push({ id: 'bottling_table', minX: 3.8, maxX: 5.2, minY: 0, maxY: 1.1, minZ: 0.8, maxZ: 2.8 });

    // Labeling Table (south-east)
    const labelTable = new THREE.Group();
    labelTable.position.set(4.5, 0, 3.7);
    labelTable.userData.interactMeta = {
      kind: 'prop',
      id: 'cellar_labeling_table',
      name: 'Labeling Table',
      typeLabel: 'Brewing Station',
      district: poi.district
    };
    const ltMesh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.88, 1.4), woodMat);
    ltMesh.position.y = 0.44;
    ltMesh.castShadow = true;
    labelTable.add(ltMesh);
    scene.add(labelTable);
    boxes.push({ id: 'labeling_table', minX: 3.8, maxX: 5.2, minY: 0, maxY: 1.1, minZ: 2.9, maxZ: 4.5 });

    // Supplier Order Crate (south-west)
    const supCrate = new THREE.Group();
    supCrate.position.set(-4.5, 0, 3.2);
    supCrate.userData.interactMeta = {
      kind: 'prop',
      id: 'cellar_supplier',
      name: 'Supplier Catalog Crate',
      typeLabel: 'Buy Ingredients [B]',
      district: poi.district
    };
    const scMesh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.85, 1.1), woodMat);
    scMesh.position.y = 0.425;
    supCrate.add(scMesh);
    scene.add(supCrate);
    boxes.push({ id: 'sup_crate', minX: -5.1, maxX: -3.9, minY: 0, maxY: 1.0, minZ: 2.6, maxZ: 3.8 });

    // Wooden shelves with moonshine bottles on the east wall
    addBox(0.9, 2.2, 3.8, 5.1, 1.1, -1.2, woodMat);
    for (let s = 0; s < 3; s++) {
      const sy = 0.55 + s * 0.65;
      for (let b = 0; b < 4; b++) {
        const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.32, 8), bottleMat);
        bottle.position.set(4.95, sy, -2.4 + b * 0.75);
        scene.add(bottle);
      }
    }
    boxes.push({ id: 'shelves', minX: 4.5, maxX: 5.7, minY: 0, maxY: 2.3, minZ: -3.2, maxZ: 0.8 });

    // Exit Trapdoor & wooden ladder near the south-west corner
    const trapdoorPos: Vec3 = { x: 0, y: 0.05, z: 3.6 };
    addBox(1.8, 0.12, 1.6, trapdoorPos.x, 0.06, trapdoorPos.z, woodMat);
    addBox(1.9, 0.14, 1.7, trapdoorPos.x, 3.45, trapdoorPos.z, ironMat);
    const ladderMat = woodMat;
    addBox(0.1, 3.4, 0.1, trapdoorPos.x - 0.4, 1.7, trapdoorPos.z + 0.5, ladderMat);
    addBox(0.1, 3.4, 0.1, trapdoorPos.x + 0.4, 1.7, trapdoorPos.z + 0.5, ladderMat);

    return {
      poi,
      scene,
      colliders: new SpatialColliderGrid(boxes, 8),
      spawnPos: { x: 0, y: 1.8, z: 1.8 },
      trapdoorPos
    };
  }

  private disposeScene(scene: THREE.Scene): void {
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
