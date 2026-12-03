import type { BrewingInventory } from './BrewingInventory';
import type { BrewingManager } from './BrewingManager';
import type { SerializedStation } from './Station';
import type { BrewingSlotItem } from './types';

export const SAVE_VERSION = 1;
const STORAGE_KEY = 'moonshine_and_money_save_v1';

export interface GameSaveData {
  version: number;
  savedAt: string;
  money: number;
  gameHour: number;
  inventory: (BrewingSlotItem | null)[];
  stations: SerializedStation[];
}

/**
 * Versioned JSON save/load system for stations (mid-brew timers/slots), inventory, money, and time.
 */
export class SaveSystem {
  private memoryFallback: string | null = null;

  /**
   * Serializes current game state to JSON and writes to localStorage.
   */
  save(
    manager: BrewingManager,
    inventory: BrewingInventory,
    money: number,
    gameHour: number
  ): GameSaveData {
    const payload: GameSaveData = {
      version: SAVE_VERSION,
      savedAt: new Date().toISOString(),
      money,
      gameHour,
      inventory: inventory.serialize(),
      stations: manager.serialize()
    };
    const json = JSON.stringify(payload);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, json);
    } else {
      this.memoryFallback = json;
    }
    return payload;
  }

  /**
   * Loads saved JSON state and restores stations and inventory mid-brew.
   */
  load(
    manager: BrewingManager,
    inventory: BrewingInventory
  ): { money: number; gameHour: number } | null {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(STORAGE_KEY)
        : this.memoryFallback;
    if (!raw) return null;

    const parsed = JSON.parse(raw) as GameSaveData;
    if (!parsed || parsed.version !== SAVE_VERSION) {
      return null;
    }

    inventory.restore(parsed.inventory);
    manager.restore(parsed.stations);
    return {
      money: parsed.money,
      gameHour: parsed.gameHour
    };
  }
}
