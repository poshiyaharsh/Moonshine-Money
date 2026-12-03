import type { EventBus } from '../core/EventBus';
import { createBatch } from './Batch';
import { calculateQualityScore, computeBarrelAgingBonus, evaluateAccident } from './QualityModel';
import type { RecipeSystem } from './RecipeSystem';
import type {
  BatchData,
  BrewingRecipeDef,
  BrewingSlotItem,
  BrewingStationDef,
  BrewingStationType,
  StationMachineState,
  WorkerHook
} from './types';

export interface SerializedStation {
  id: string;
  type: BrewingStationType;
  state: StationMachineState;
  recipeId: string | null;
  progressMinutes: number;
  tier: number;
  tempSetting: number;
  stirBonus: number;
  bottlingBonus: number;
  selectedBrandId: string | null;
  inputSlots: (BrewingSlotItem | null)[];
  outputSlots: (BrewingSlotItem | null)[];
  errorReason: string | null;
}

/**
 * Generic production station with state machine (Idle -> Loaded -> Running -> Done -> Blocked/Failed)
 * driven by in-game minutes.
 */
export class BrewingStation {
  public state: StationMachineState = 'Idle';
  public inputSlots: (BrewingSlotItem | null)[];
  public outputSlots: (BrewingSlotItem | null)[];
  public currentRecipe: BrewingRecipeDef | null = null;
  public progressMinutes = 0;
  public tier = 1;
  public worker: WorkerHook | null = null;
  public errorReason: string | null = null;

  // Mini-interaction parameters (0..100)
  public tempSetting = 80;
  public stirBonus = 75;
  public bottlingBonus = 80;
  public selectedBrandId: string | null = 'harlow_lightning';

  private heatEmitAccum = 0;

  /**
   * Constructs a BrewingStation from its stations.json definition.
   */
  constructor(
    public readonly id: string,
    public readonly def: BrewingStationDef,
    private readonly recipes: RecipeSystem,
    private readonly bus?: EventBus
  ) {
    this.inputSlots = Array.from({ length: def.inputSlots }, () => null);
    this.outputSlots = Array.from({ length: def.outputSlots }, () => null);
  }

  /**
   * Assigns a recipe supported by this station and refreshes state.
   */
  setRecipe(recipeId: string): void {
    const rec = this.recipes.getRecipe(recipeId);
    if (!rec || rec.stationType !== this.def.id) {
      throw new Error(`Recipe ${recipeId} is not supported by ${this.def.id}`);
    }
    this.currentRecipe = rec;
    this.tempSetting = rec.tuning.idealTemp;
    this.refreshState();
  }

  /**
   * Inserts an item stack into the first matching or empty input slot.
   */
  insertInput(item: BrewingSlotItem): boolean {
    if (item.qty <= 0) return false;
    const def = this.recipes.getItem(item.itemId);
    const maxStack = def?.stackSize ?? 20;

    for (const slot of this.inputSlots) {
      if (slot && slot.itemId === item.itemId && slot.quality === item.quality && slot.qty < maxStack) {
        const take = Math.min(maxStack - slot.qty, item.qty);
        slot.qty += take;
        item.qty -= take;
        if (item.qty <= 0) {
          this.refreshState();
          return true;
        }
      }
    }

    for (let i = 0; i < this.inputSlots.length; i++) {
      if (this.inputSlots[i] === null) {
        this.inputSlots[i] = { ...item, batch: item.batch ? { ...item.batch } : undefined };
        this.refreshState();
        return true;
      }
    }

    return false;
  }

  /**
   * Removes and returns the item in input slot `index`.
   */
  takeInput(index: number): BrewingSlotItem | null {
    const item = this.inputSlots[index] ?? null;
    this.inputSlots[index] = null;
    this.refreshState();
    return item;
  }

  /**
   * Starts brewing if inputs are valid and output has space.
   */
  start(): boolean {
    if (!this.currentRecipe) {
      this.errorReason = 'No recipe selected';
      this.state = 'Blocked';
      return false;
    }
    const validation = this.recipes.validateInputs(this.currentRecipe, this.inputSlots);
    if (!validation.valid) {
      this.errorReason = validation.reason ?? 'Invalid inputs';
      this.state = 'Blocked';
      return false;
    }
    if (!this.hasFreeOutputSlot()) {
      this.errorReason = 'Output slots full';
      this.state = 'Blocked';
      return false;
    }

    this.errorReason = null;
    this.state = 'Running';
    this.bus?.emit('STATION_STARTED', {
      stationId: this.id,
      stationType: this.def.id,
      recipeId: this.currentRecipe.id
    });
    return true;
  }

  /**
   * Advances the station timer by `deltaGameMinutes` and resolves completion/accidents.
   */
  update(deltaGameMinutes: number, accidentRoll = Math.random()): void {
    if (this.state !== 'Running' || !this.currentRecipe || deltaGameMinutes <= 0) return;

    const tierMult = this.def.upgradeTiers.find((t) => t.tier === this.tier)?.speedMult ?? 1.0;
    const workerMult = this.worker?.speedMultiplier ?? 1.0;
    const effectiveDt = deltaGameMinutes * this.def.speed * tierMult * workerMult;

    this.progressMinutes += effectiveDt;
    this.heatEmitAccum += deltaGameMinutes;
    if (this.heatEmitAccum >= 15) {
      this.heatEmitAccum = 0;
      this.bus?.emit('HEAT_CONTRIBUTION', {
        stationId: this.id,
        amountPerHour: this.def.heatPerHour,
        noise: this.def.noise,
        smoke: this.def.smoke
      });
    }

    if (this.progressMinutes < this.currentRecipe.durationMinutes) return;

    this.completeBatch(accidentRoll);
  }

  /**
   * Completes the current batch immediately (also used by F3 debug).
   */
  completeBatch(accidentRoll = 0.99, forceBadBatch = false): BatchData | null {
    if (!this.currentRecipe) return null;
    const recipe = this.currentRecipe;
    const validation = this.recipes.validateInputs(recipe, this.inputSlots);
    if (!validation.valid) {
      this.state = 'Blocked';
      this.errorReason = validation.reason ?? 'Missing inputs';
      return null;
    }

    const consumed = this.consumeRecipeInputs(recipe, validation.matchedExtras.map((e) => e.itemId));
    const ingredientAvg =
      consumed.length > 0
        ? consumed.reduce((s, c) => s + c.quality, 0) / consumed.length
        : 50;

    const tempDiff = Math.abs(this.tempSetting - recipe.tuning.idealTemp);
    const tempAccuracy = Math.max(0, 100 - (tempDiff / Math.max(1, recipe.tuning.tempTolerance)) * 55);
    const fermentAccuracy =
      this.def.id === 'mash_tub' ? this.stirBonus : this.def.id === 'bottling_table' ? this.bottlingBonus : 78;
    const ageDays = this.def.id === 'barrel_rack' ? 7 : consumed.find((c) => c.batch)?.batch?.ageDays ?? 0;
    const agingBonus = computeBarrelAgingBonus(ageDays, this.tier >= 2 ? 1.15 : 1.0);

    const purityBase = recipe.tuning.basePurity + (this.worker?.skillBonus ?? 0);
    const variant = this.recipes.resolveVariant('smooth', validation.matchedExtras);

    const accident = forceBadBatch
      ? { kind: 'spoiled_batch' as const, reason: 'Forced bad batch (Debug)' }
      : evaluateAccident(recipe.tuning.accidentChance, tempAccuracy, purityBase, accidentRoll);

    if (accident.kind === 'small_fire' || accident.kind === 'leaking_still') {
      this.state = 'Failed';
      this.progressMinutes = 0;
      this.errorReason = accident.reason;
      this.bus?.emit('STATION_FAILED', {
        stationId: this.id,
        stationType: this.def.id,
        reason: accident.reason,
        state: 'Failed'
      });
      return null;
    }

    const contaminated = accident.kind === 'spoiled_batch';
    const breakdown = calculateQualityScore({
      ingredientAvg,
      purity: contaminated ? 20 : purityBase + variant.qualityBonus,
      tempAccuracy,
      fermentAccuracy,
      agingBonus,
      contaminated
    });

    const brand =
      this.def.id === 'labeling_table' && this.selectedBrandId
        ? this.recipes.getBrand(this.selectedBrandId)
        : undefined;

    const batch = createBatch({
      type: recipe.output.itemId,
      variantName: variant.variantName,
      ingredients: consumed.map((c) => ({ itemId: c.itemId, quality: c.quality })),
      purity: breakdown.purity,
      strength: recipe.tuning.baseAbv,
      flavorProfile: contaminated ? 'harsh' : variant.flavor,
      qualityScore: breakdown.qualityScore,
      ageDays,
      contaminated,
      badBatch: breakdown.badBatch,
      brandId: brand?.id,
      brandName: brand?.name
    });

    this.placeOutput({
      itemId: recipe.output.itemId,
      qty: recipe.output.amount,
      quality: batch.qualityScore,
      batch
    });

    this.progressMinutes = 0;
    this.state = 'Done';
    this.errorReason = contaminated ? accident.reason : null;
    this.bus?.emit('STATION_DONE', {
      stationId: this.id,
      stationType: this.def.id,
      batch
    });
    return batch;
  }

  /**
   * Collects all output items from the station and resets state.
   */
  collectAllOutput(): BrewingSlotItem[] {
    const items: BrewingSlotItem[] = [];
    for (let i = 0; i < this.outputSlots.length; i++) {
      const slot = this.outputSlots[i];
      if (!slot) continue;
      items.push(slot);
      this.outputSlots[i] = null;
      this.bus?.emit('BATCH_COLLECTED', {
        stationId: this.id,
        itemId: slot.itemId,
        qty: slot.qty,
        batch: slot.batch
      });
    }
    this.refreshState();
    return items;
  }

  /**
   * Clears a Failed/Blocked error state.
   */
  resetFault(): void {
    this.errorReason = null;
    this.progressMinutes = 0;
    this.refreshState();
  }

  /**
   * Returns normalized progress [0..1].
   */
  getProgress(): number {
    if (!this.currentRecipe || this.currentRecipe.durationMinutes <= 0) return 0;
    return Math.min(1, this.progressMinutes / this.currentRecipe.durationMinutes);
  }

  /**
   * Returns remaining in-game minutes.
   */
  getRemainingMinutes(): number {
    if (!this.currentRecipe) return 0;
    return Math.max(0, Math.ceil(this.currentRecipe.durationMinutes - this.progressMinutes));
  }

  /**
   * Serializes this station for save/load.
   */
  serialize(): SerializedStation {
    return {
      id: this.id,
      type: this.def.id,
      state: this.state,
      recipeId: this.currentRecipe?.id ?? null,
      progressMinutes: this.progressMinutes,
      tier: this.tier,
      tempSetting: this.tempSetting,
      stirBonus: this.stirBonus,
      bottlingBonus: this.bottlingBonus,
      selectedBrandId: this.selectedBrandId,
      inputSlots: this.inputSlots.map((s) => (s ? { ...s } : null)),
      outputSlots: this.outputSlots.map((s) => (s ? { ...s } : null)),
      errorReason: this.errorReason
    };
  }

  /**
   * Restores station state mid-brew from serialized save data.
   */
  restore(data: SerializedStation): void {
    this.state = data.state;
    this.progressMinutes = data.progressMinutes;
    this.tier = data.tier;
    this.tempSetting = data.tempSetting;
    this.stirBonus = data.stirBonus;
    this.bottlingBonus = data.bottlingBonus;
    this.selectedBrandId = data.selectedBrandId;
    this.errorReason = data.errorReason;
    this.currentRecipe = data.recipeId ? (this.recipes.getRecipe(data.recipeId) ?? null) : null;
    this.inputSlots = data.inputSlots.map((s) => (s ? { ...s } : null));
    this.outputSlots = data.outputSlots.map((s) => (s ? { ...s } : null));
  }

  private refreshState(): void {
    if (this.state === 'Running' || this.state === 'Failed') return;
    if (this.outputSlots.some((s) => s !== null)) {
      this.state = 'Done';
      return;
    }
    const hasAnyInput = this.inputSlots.some((s) => s !== null);
    if (!hasAnyInput) {
      this.state = 'Idle';
      this.errorReason = null;
      return;
    }
    if (this.currentRecipe) {
      const v = this.recipes.validateInputs(this.currentRecipe, this.inputSlots);
      this.state = v.valid ? 'Loaded' : 'Blocked';
      this.errorReason = v.valid ? null : (v.reason ?? null);
    } else {
      this.state = 'Loaded';
    }
  }

  private hasFreeOutputSlot(): boolean {
    return this.outputSlots.some((s) => s === null);
  }

  private placeOutput(item: BrewingSlotItem): void {
    for (let i = 0; i < this.outputSlots.length; i++) {
      if (this.outputSlots[i] === null) {
        this.outputSlots[i] = item;
        return;
      }
    }
  }

  private consumeRecipeInputs(
    recipe: BrewingRecipeDef,
    extraIds: string[]
  ): BrewingSlotItem[] {
    const consumed: BrewingSlotItem[] = [];

    for (const req of recipe.inputs) {
      let rem = req.amount;
      for (let i = 0; i < this.inputSlots.length && rem > 0; i++) {
        const s = this.inputSlots[i];
        if (!s || s.itemId !== req.itemId) continue;
        const take = Math.min(s.qty, rem);
        consumed.push({ itemId: s.itemId, qty: take, quality: s.quality, batch: s.batch });
        s.qty -= take;
        rem -= take;
        if (s.qty <= 0) this.inputSlots[i] = null;
      }
    }

    for (const exId of extraIds) {
      for (let i = 0; i < this.inputSlots.length; i++) {
        const s = this.inputSlots[i];
        if (!s || s.itemId !== exId) continue;
        consumed.push({ itemId: s.itemId, qty: 1, quality: s.quality, batch: s.batch });
        s.qty -= 1;
        if (s.qty <= 0) this.inputSlots[i] = null;
        break;
      }
    }

    return consumed;
  }
}
