import type { RecipeSystem } from './RecipeSystem';
import type { BrewingSlotItem } from './types';

function canStack(a: BrewingSlotItem, b: BrewingSlotItem): boolean {
  return (
    a.itemId === b.itemId &&
    a.quality === b.quality &&
    a.batch?.brandId === b.batch?.brandId &&
    a.batch?.variantName === b.batch?.variantName
  );
}

/**
 * Slot-based player inventory with strict quality/brand stacking rules and hotbar.
 */
export class BrewingInventory {
  private slots: (BrewingSlotItem | null)[];

  /**
   * Creates an inventory with `maxSlots` total slots (first 8 form the hotbar).
   */
  constructor(
    public readonly maxSlots: number,
    private readonly recipes: RecipeSystem
  ) {
    this.slots = Array.from({ length: maxSlots }, () => null);
  }

  /** Returns all inventory slots. */
  getSlots(): ReadonlyArray<BrewingSlotItem | null> {
    return this.slots;
  }

  /** Returns a specific slot by index. */
  getSlot(index: number): BrewingSlotItem | null {
    return this.slots[index] ?? null;
  }

  /**
   * Adds an item stack, stacking only when itemId, quality, and brand match. Returns leftover qty.
   */
  addItem(item: BrewingSlotItem): number {
    if (item.qty <= 0) return 0;
    const def = this.recipes.getItem(item.itemId);
    const maxStack = def?.stackSize ?? 20;
    let remaining = item.qty;

    for (const slot of this.slots) {
      if (!slot || !canStack(slot, item)) continue;
      const space = maxStack - slot.qty;
      if (space <= 0) continue;
      const take = Math.min(space, remaining);
      slot.qty += take;
      remaining -= take;
      if (remaining === 0) return 0;
    }

    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i] !== null) continue;
      const take = Math.min(maxStack, remaining);
      this.slots[i] = {
        itemId: item.itemId,
        qty: take,
        quality: item.quality,
        batch: item.batch ? { ...item.batch } : undefined
      };
      remaining -= take;
      if (remaining === 0) return 0;
    }

    return remaining;
  }

  /** Removes 1 or `qty` from a specific slot index and returns it. */
  takeFromSlot(index: number, qty = 1): BrewingSlotItem | null {
    const slot = this.slots[index];
    if (!slot || qty <= 0) return null;
    const take = Math.min(slot.qty, qty);
    const taken: BrewingSlotItem = {
      itemId: slot.itemId,
      qty: take,
      quality: slot.quality,
      batch: slot.batch ? { ...slot.batch } : undefined
    };
    slot.qty -= take;
    if (slot.qty <= 0) this.slots[index] = null;
    return taken;
  }

  /** Counts total quantity of `itemId` across all slots. */
  countItem(itemId: string): number {
    let total = 0;
    for (const slot of this.slots) {
      if (slot && slot.itemId === itemId) total += slot.qty;
    }
    return total;
  }

  /** Swaps two inventory slots. */
  swapSlots(a: number, b: number): void {
    if (a < 0 || a >= this.maxSlots || b < 0 || b >= this.maxSlots || a === b) return;
    const tmp = this.slots[a];
    this.slots[a] = this.slots[b];
    this.slots[b] = tmp;
  }

  /** Serializes inventory slots for saving. */
  serialize(): (BrewingSlotItem | null)[] {
    return this.slots.map((s) => (s ? { ...s, batch: s.batch ? { ...s.batch } : undefined } : null));
  }

  /** Restores inventory slots from save data. */
  restore(saved: ReadonlyArray<BrewingSlotItem | null>): void {
    for (let i = 0; i < this.maxSlots; i++) {
      const s = saved[i] ?? null;
      this.slots[i] = s ? { ...s, batch: s.batch ? { ...s.batch } : undefined } : null;
    }
  }
}
