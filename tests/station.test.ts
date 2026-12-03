import { describe, expect, it } from 'vitest';
import itemsData from '../data/items.json';
import recipesData from '../data/recipes.json';
import { GameDataRegistry } from '../src/core/dataLoader';
import { Inventory } from '../src/core/inventory';
import { Station } from '../src/core/station';
import type { ItemsFile, RecipesFile } from '../src/core/dataLoader';

describe('Station & Brewing System', () => {
  const registry = new GameDataRegistry(
    itemsData as ItemsFile,
    recipesData as RecipesFile
  );

  it('produces corn_mash from corn_grain and cane_sugar', () => {
    const mashTub = new Station('tub-1', 'Oak Mash Tub', 'mash_tub');
    const recipe = registry.getRecipe('mash_corn')!;
    mashTub.assignRecipe(recipe);

    mashTub.insertItem({ itemId: 'corn_grain', qty: 2 });
    mashTub.insertItem({ itemId: 'cane_sugar', qty: 1 });

    expect(mashTub.hasInputs()).toBe(true);
    expect(mashTub.update(3)).toBe(false);
    expect(mashTub.getProgress()).toBeCloseTo(0.5);

    expect(mashTub.update(3)).toBe(true);
    const out = mashTub.collectAllOutput();
    expect(out).toHaveLength(1);
    expect(out[0].itemId).toBe('corn_mash');
    expect(out[0].qty).toBe(1);
    expect(out[0].stats?.quality).toBe(55);
  });

  it('applies worker speed and skill bonuses', () => {
    const still = new Station('still-1', 'Copper Pot Still', 'still');
    still.assignRecipe(registry.getRecipe('distill_moonshine')!);
    still.worker = {
      id: 'w-1',
      name: 'Old Pete',
      role: 'brewer',
      speed: 2,
      skill: 2,
      loyalty: 0.9,
      wage: 15
    };

    still.insertItem({
      itemId: 'fermented_wash',
      qty: 1,
      stats: { quality: 60, purity: 55, strength: 55 }
    });

    // 8s recipe at 2x speed finishes in 4s
    expect(still.update(4)).toBe(true);
    const out = still.collectAllOutput();
    expect(out[0].itemId).toBe('raw_moonshine');
    expect(out[0].stats?.quality).toBe(73); // 60 + 8 + 5
    expect(out[0].stats?.purity).toBe(75);  // 55 + 15 + 5
  });

  it('stacks compatible items in Inventory and splits incompatible stats', () => {
    const inv = new Inventory(8, registry);
    inv.addItem('corn_grain', 5);
    inv.addItem('corn_grain', 4);
    expect(inv.countItem('corn_grain')).toBe(9);
    expect(inv.getSlot(0)?.qty).toBe(9);

    inv.addItem('raw_moonshine', 1, { quality: 60, purity: 70, strength: 80 });
    inv.addItem('raw_moonshine', 1, { quality: 90, purity: 95, strength: 85 });
    expect(inv.getSlot(1)?.qty).toBe(1);
    expect(inv.getSlot(2)?.qty).toBe(1);
  });
});
