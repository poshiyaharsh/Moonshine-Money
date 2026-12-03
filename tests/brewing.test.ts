import { describe, expect, it } from 'vitest';
import brandsJson from '../src/data/brands.json';
import itemsJson from '../src/data/items.json';
import recipesJson from '../src/data/recipes.json';
import stationsJson from '../src/data/stations.json';
import { BrewingInventory } from '../src/brewing/BrewingInventory';
import { BrewingManager } from '../src/brewing/BrewingManager';
import { calculateQualityScore, computeBarrelAgingBonus, computeBatchSalePrice } from '../src/brewing/QualityModel';
import { RecipeSystem } from '../src/brewing/RecipeSystem';
import { SaveSystem } from '../src/brewing/SaveSystem';
import { EventBus } from '../src/core/EventBus';

describe('Brewing & Station System', () => {
  const recipes = new RecipeSystem(itemsJson, recipesJson, stationsJson, brandsJson);

  it('computes QualityModel formula and bad-batch penalty accurately', () => {
    const res = calculateQualityScore({
      ingredientAvg: 80,
      purity: 90,
      tempAccuracy: 100,
      fermentAccuracy: 80,
      agingBonus: 50
    });
    // 80*0.35 + 90*0.30 + 100*0.15 + 80*0.10 + 50*0.10 = 28 + 27 + 15 + 8 + 5 = 83
    expect(res.qualityScore).toBe(83);
    expect(res.badBatch).toBe(false);

    const bad = calculateQualityScore({
      ingredientAvg: 60,
      purity: 20,
      tempAccuracy: 50,
      fermentAccuracy: 50,
      agingBonus: 0,
      contaminated: true
    });
    expect(bad.badBatch).toBe(true);
    expect(computeBatchSalePrice(50, {
      id: 'b1', type: 'raw_moonshine', ingredients: [], purity: 20, strength: 50,
      flavorProfile: 'harsh', qualityScore: bad.qualityScore, ageDays: 0, contaminated: true, badBatch: true
    })).toBeLessThan(20);

    expect(computeBarrelAgingBonus(5)).toBeGreaterThan(computeBarrelAgingBonus(1));
  });

  it('enforces quality-aware stacking rules in BrewingInventory', () => {
    const inv = new BrewingInventory(16, recipes);
    inv.addItem({ itemId: 'corn', qty: 5, quality: 70 });
    inv.addItem({ itemId: 'corn', qty: 4, quality: 70 });
    inv.addItem({ itemId: 'corn', qty: 3, quality: 90 });

    expect(inv.getSlot(0)?.qty).toBe(9);
    expect(inv.getSlot(1)?.qty).toBe(3);
    expect(inv.countItem('corn')).toBe(12);
  });

  it('runs the full mash -> ferment -> distill -> bottle -> label loop and mid-brew save/load', () => {
    const bus = new EventBus();
    const events: string[] = [];
    bus.on('STATION_STARTED', () => events.push('started'));
    bus.on('STATION_DONE', () => events.push('done'));
    bus.on('BATCH_COLLECTED', () => events.push('collected'));

    const manager = new BrewingManager(recipes, bus);
    const inv = new BrewingInventory(16, recipes);
    const saveSys = new SaveSystem();

    // 1. Mash Tub: corn(2) + sugar(1) + water(1) -> raw_mash
    const mashTub = manager.getStation('cellar_mash_tub')!;
    expect(mashTub.state).toBe('Idle');
    mashTub.insertInput({ itemId: 'corn', qty: 2, quality: 75 });
    mashTub.insertInput({ itemId: 'sugar', qty: 1, quality: 75 });
    mashTub.insertInput({ itemId: 'water', qty: 1, quality: 80 });
    expect(mashTub.state).toBe('Loaded');
    expect(mashTub.start()).toBe(true);
    expect(mashTub.state).toBe('Running');

    // Save mid-brew at 10/20 minutes, restore into fresh manager, and finish
    manager.update(10, 0.99);
    saveSys.save(manager, inv, 250, 14.5);

    const manager2 = new BrewingManager(recipes, bus);
    const inv2 = new BrewingInventory(16, recipes);
    const loaded = saveSys.load(manager2, inv2);
    expect(loaded?.money).toBe(250);

    const mashTub2 = manager2.getStation('cellar_mash_tub')!;
    expect(mashTub2.state).toBe('Running');
    expect(mashTub2.progressMinutes).toBeCloseTo(10);
    manager2.update(12, 0.99);
    expect(mashTub2.state).toBe('Done');

    const mashOut = mashTub2.collectAllOutput();
    expect(mashOut[0].itemId).toBe('raw_mash');

    // 2. Fermenter: raw_mash + yeast -> wash
    const ferm = manager2.getStation('cellar_fermenter')!;
    ferm.insertInput(mashOut[0]);
    ferm.insertInput({ itemId: 'yeast', qty: 1, quality: 80 });
    expect(ferm.start()).toBe(true);
    manager2.update(50, 0.99);
    const washOut = ferm.collectAllOutput();
    expect(washOut[0].itemId).toBe('wash');

    // 3. Pot Still: wash + water -> raw_moonshine
    const still = manager2.getStation('cellar_pot_still')!;
    still.insertInput(washOut[0]);
    still.insertInput({ itemId: 'water', qty: 1, quality: 80 });
    expect(still.start()).toBe(true);
    still.completeBatch(0.99);
    const shineOut = still.collectAllOutput();
    expect(shineOut[0].itemId).toBe('raw_moonshine');

    // 4. Bottling Table: raw_moonshine + empty_bottle + cork -> bottled_moonshine
    const bottler = manager2.getStation('cellar_bottling_table')!;
    bottler.insertInput(shineOut[0]);
    bottler.insertInput({ itemId: 'empty_bottle', qty: 1, quality: 80 });
    bottler.insertInput({ itemId: 'cork', qty: 1, quality: 80 });
    expect(bottler.start()).toBe(true);
    manager2.update(15, 0.99);
    const bottled = bottler.collectAllOutput();
    expect(bottled[0].itemId).toBe('bottled_moonshine');

    // 5. Labeling Table: bottled_moonshine + label_paper -> branded bottled_moonshine
    const labeler = manager2.getStation('cellar_labeling_table')!;
    labeler.selectedBrandId = 'velvet_key_reserve';
    labeler.insertInput(bottled[0]);
    labeler.insertInput({ itemId: 'label_paper', qty: 1, quality: 85 });
    expect(labeler.start()).toBe(true);
    manager2.update(10, 0.99);
    const labeled = labeler.collectAllOutput();
    expect(labeled[0].batch?.brandName).toBe('Velvet Key Reserve');

    inv2.addItem(labeled[0]);
    expect(inv2.countItem('bottled_moonshine')).toBe(1);
    expect(events).toContain('started');
    expect(events).toContain('done');
    expect(events).toContain('collected');
  });
});
