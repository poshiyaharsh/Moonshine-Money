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

    // Copper pot still + condenser
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.72, 1.15, 14), copperMat);
    pot.position.set(-3.4, 0.575, -3.2);
    pot.castShadow = true;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.32, 0.85, 10), copperMat);
    neck.position.set(-3.4, 1.55, -3.2);
    const condenser = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 10), ironMat);
    condenser.position.set(-2.2, 0.45, -3.2);
    scene.add(pot, neck, condenser);
    boxes.push({ id: 'still', minX: -4.2, maxX: -1.8, minY: 0, maxY: 2.2, minZ: -4.0, maxZ: -2.4 });

    // Oak barrels along the back-right wall
    for (let i = 0; i < 3; i++) {
      const bx = 0.6 + i * 1.45;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 12), woodMat);
      barrel.position.set(bx, 0.55, -3.7);
      barrel.castShadow = true;
      scene.add(barrel);
      boxes.push({
        id: `barrel_${i}`,
        minX: bx - 0.5,
        maxX: bx + 0.5,
        minY: 0,
        maxY: 1.2,
        minZ: -4.2,
        maxZ: -3.2
      });
    }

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
