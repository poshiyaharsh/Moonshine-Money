import type { BatchData, BrewingStationType, StationMachineState } from '../brewing/types';
import type { DistrictId, PoiConfig, Vec2 } from '../world/types';

export interface WorldEventMap {
  POI_HOVER: { poi: PoiConfig | null };
  POI_CLICK: { poi: PoiConfig };
  WAYPOINT_SET: { position: Vec2; label: string; path: Vec2[] };
  DOOR_OPEN: { poi: PoiConfig };
  BUILDING_INSPECT: { id: string; name: string; district: DistrictId; owner: string; rent: number; risk: string };
  STATION_STARTED: { stationId: string; stationType: BrewingStationType; recipeId: string };
  STATION_DONE: { stationId: string; stationType: BrewingStationType; batch: BatchData };
  STATION_FAILED: { stationId: string; stationType: BrewingStationType; reason: string; state: StationMachineState };
  BATCH_COLLECTED: { stationId: string; itemId: string; qty: number; batch?: BatchData };
  HEAT_CONTRIBUTION: { stationId: string; amountPerHour: number; noise: number; smoke: number };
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
