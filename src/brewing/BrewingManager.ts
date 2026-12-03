import type { EventBus } from '../core/EventBus';
import type { RecipeSystem } from './RecipeSystem';
import { BrewingStation, type SerializedStation } from './Station';
import type { BrewingStationType } from './types';

const CELLAR_STATION_ORDER: BrewingStationType[] = [
  'mash_tub',
  'fermenter',
  'pot_still',
  'barrel_rack',
  'bottling_table',
  'labeling_table'
];

/**
 * Owns all brewing stations, ticks them with in-game time, and handles serialization.
 */
export class BrewingManager {
  public readonly stations = new Map<string, BrewingStation>();

  /**
   * Initializes the 6 home cellar stations from stations.json definitions.
   */
  constructor(
    public readonly recipes: RecipeSystem,
    bus?: EventBus
  ) {
    for (const type of CELLAR_STATION_ORDER) {
      const def = recipes.getStationDef(type);
      if (!def) continue;
      const station = new BrewingStation(`cellar_${type}`, def, recipes, bus);
      if (def.supportedRecipes.length > 0) {
        station.setRecipe(def.supportedRecipes[0]);
      }
      this.stations.set(station.id, station);
    }
  }

  /** Returns a station by id. */
  getStation(id: string): BrewingStation | undefined {
    return this.stations.get(id);
  }

  /** Returns all stations as an array. */
  getAllStations(): BrewingStation[] {
    return Array.from(this.stations.values());
  }

  /** Returns stations currently in Running state. */
  getRunningStations(): BrewingStation[] {
    return this.getAllStations().filter((s) => s.state === 'Running');
  }

  /** Returns stations with completed batches ready to collect. */
  getDoneStations(): BrewingStation[] {
    return this.getAllStations().filter((s) => s.state === 'Done');
  }

  /** Returns stations currently Blocked or Failed. */
  getBlockedStations(): BrewingStation[] {
    return this.getAllStations().filter((s) => s.state === 'Blocked' || s.state === 'Failed');
  }

  /**
   * Advances all stations by `deltaGameMinutes`.
   */
  update(deltaGameMinutes: number, accidentRoll?: number): void {
    if (deltaGameMinutes <= 0) return;
    for (const station of this.stations.values()) {
      station.update(deltaGameMinutes, accidentRoll);
    }
  }

  /** Serializes all stations for saving. */
  serialize(): SerializedStation[] {
    return this.getAllStations().map((s) => s.serialize());
  }

  /** Restores all stations from serialized save data. */
  restore(data: readonly SerializedStation[]): void {
    for (const entry of data) {
      const st = this.stations.get(entry.id);
      if (st) st.restore(entry);
    }
  }
}
