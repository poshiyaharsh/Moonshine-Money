import type { GameDataRegistry } from './dataLoader';
import type { BatchStats, ItemStack } from './types';

function statsEqual(a?: BatchStats, b?: BatchStats): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.quality === b.quality &&
    a.purity === b.purity &&
    a.strength === b.strength &&
    a.label === b.label
  );
}

/**
 * Slot-based inventory with stacking and item queries.
 */
export class Inventory {
  private slots: (ItemStack | null)[];

  constructor(
    public readonly maxSlots: number,
    private readonly registry: GameDataRegistry
  ) {
    this.slots = Array.from({ length: maxSlots }, () => null);
  }

  getSlots(): ReadonlyArray<ItemStack | null> {
    return this.slots;
  }

  getSlot(index: number): ItemStack | null {
    return this.slots[index] ?? null;
  }

  /**
   * Adds as many items as fit and returns any leftover quantity.
   */
  addItem(itemId: string, qty: number, stats?: BatchStats): number {
    if (qty <= 0) return 0;
    const def = this.registry.getItem(itemId);
    const maxStack = def?.stackSize ?? 1;
    let remaining = qty;

    for (const slot of this.slots) {
      if (!slot || slot.itemId !== itemId || !statsEqual(slot.stats, stats)) continue;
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
        itemId,
        qty: take,
        stats: stats ? { ...stats } : undefined
      };
      remaining -= take;
      if (remaining === 0) return 0;
    }

    return remaining;
  }

  countItem(itemId: string): number {
    let total = 0;
    for (const slot of this.slots) {
      if (slot && slot.itemId === itemId) total += slot.qty;
    }
    return total;
  }

  /**
   * Removes up to `qty` of `itemId`. Returns the removed stacks (preserving stats).
   */
  removeItem(itemId: string, qty: number): ItemStack[] {
    if (qty <= 0 || this.countItem(itemId) < qty) return [];
    let remaining = qty;
    const removed: ItemStack[] = [];

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot || slot.itemId !== itemId) continue;
      const take = Math.min(slot.qty, remaining);
      removed.push({
        itemId,
        qty: take,
        stats: slot.stats ? { ...slot.stats } : undefined
      });
      slot.qty -= take;
      remaining -= take;
      if (slot.qty === 0) {
        this.slots[i] = null;
      }
      if (remaining === 0) break;
    }

    return removed;
  }

  swapSlots(indexA: number, indexB: number): void {
    if (
      indexA < 0 ||
      indexA >= this.maxSlots ||
      indexB < 0 ||
      indexB >= this.maxSlots ||
      indexA === indexB
    ) {
      return;
    }
    const temp = this.slots[indexA];
    this.slots[indexA] = this.slots[indexB];
    this.slots[indexB] = temp;
  }
}
