import type { DistrictId, PoiConfig, Vec2 } from '../world/types';

export interface WorldEventMap {
  POI_HOVER: { poi: PoiConfig | null };
  POI_CLICK: { poi: PoiConfig };
  WAYPOINT_SET: { position: Vec2; label: string; path: Vec2[] };
  DOOR_OPEN: { poi: PoiConfig };
  BUILDING_INSPECT: { id: string; name: string; district: DistrictId; owner: string; rent: number; risk: string };
}

type Listener<T> = (payload: T) => void;

/**
 * Strongly-typed event bus for world interactions, POIs, doors, and waypoints.
 */
export class EventBus {
  private listeners = new Map<keyof WorldEventMap, Set<Listener<never>>>();

  /**
   * Subscribes a handler to a typed world event and returns an unsubscribe function.
   */
  on<K extends keyof WorldEventMap>(event: K, handler: Listener<WorldEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as Listener<never>);
    return () => set?.delete(handler as Listener<never>);
  }

  /**
   * Emits a typed event to all registered listeners.
   */
  emit<K extends keyof WorldEventMap>(event: K, payload: WorldEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<WorldEventMap[K]>)(payload);
    }
  }
}
