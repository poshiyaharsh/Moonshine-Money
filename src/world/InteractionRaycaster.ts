import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { DistrictId, PoiConfig } from './types';

export interface RaycastHitInfo {
  kind: 'poi' | 'building' | 'prop' | 'npc';
  id: string;
  name: string;
  typeLabel: string;
  district: DistrictId | 'harlow_bay';
  object: THREE.Object3D;
  poi?: PoiConfig;
  distance: number;
}

/**
 * Raycasts from the camera (center crosshair or mouse pointer) against buildings, POIs, and props,
 * displaying a hover highlight box, tooltip, and emitting typed EventBus events.
 */
export class InteractionRaycaster {
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2(0, 0);
  private readonly highlightBox: THREE.Box3Helper;
  private readonly tempBox = new THREE.Box3();
  private currentHit: RaycastHitInfo | null = null;
  private lastPoiId: string | null = null;

  /**
   * Creates the raycaster and adds a hover highlight wireframe to the scene.
   */
  constructor(
    scene: THREE.Scene,
    private readonly bus: EventBus,
    maxDistance = 42
  ) {
    this.raycaster.far = maxDistance;
    this.highlightBox = new THREE.Box3Helper(new THREE.Box3(), 0xffd166);
    this.highlightBox.visible = false;
    scene.add(this.highlightBox);
  }

  /**
   * Returns the current hovered hit info (used by F1 debug and tooltips).
   */
  getCurrentHit(): RaycastHitInfo | null {
    return this.currentHit;
  }

  /**
   * Updates the raycast from center screen (pointer-locked) or normalized mouse coordinates.
   */
  update(
    camera: THREE.Camera,
    targets: readonly THREE.Object3D[],
    pointerNdc?: { x: number; y: number }
  ): RaycastHitInfo | null {
    if (pointerNdc) {
      this.pointer.set(pointerNdc.x, pointerNdc.y);
    } else {
      this.pointer.set(0, 0);
    }

    this.raycaster.setFromCamera(this.pointer, camera);
    const hits = this.raycaster.intersectObjects(targets as THREE.Object3D[], true);

    let resolved: RaycastHitInfo | null = null;
    for (const h of hits) {
      const meta = this.findMetadata(h.object);
      if (meta) {
        resolved = {
          kind: meta.kind,
          id: meta.id,
          name: meta.name,
          typeLabel: meta.typeLabel,
          district: meta.district,
          object: meta.root,
          poi: meta.poi,
          distance: h.distance
        };
        break;
      }
    }

    this.currentHit = resolved;

    if (resolved) {
      this.tempBox.setFromObject(resolved.object);
      this.highlightBox.box.copy(this.tempBox);
      this.highlightBox.visible = true;
    } else {
      this.highlightBox.visible = false;
    }

    const nextPoiId = resolved?.poi?.id ?? null;
    if (nextPoiId !== this.lastPoiId) {
      this.lastPoiId = nextPoiId;
      this.bus.emit('POI_HOVER', { poi: resolved?.poi ?? null });
    }

    return resolved;
  }

  private findMetadata(obj: THREE.Object3D): {
    kind: RaycastHitInfo['kind'];
    id: string;
    name: string;
    typeLabel: string;
    district: DistrictId | 'harlow_bay';
    poi?: PoiConfig;
    root: THREE.Object3D;
  } | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur.userData?.interactMeta) {
        return { ...cur.userData.interactMeta, root: cur };
      }
      cur = cur.parent;
    }
    return null;
  }
}
