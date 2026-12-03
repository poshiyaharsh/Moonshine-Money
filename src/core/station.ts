import type { BatchStats, Employee, ItemStack, RecipeDefinition, StationType } from './types';

function clampStat(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Generic production station reused for mash tubs, fermenters, stills, barrels, and bottling tables.
 */
export class Station {
  public input: ItemStack[] = [];
  public output: ItemStack[] = [];
  public timer = 0;
  public recipe?: RecipeDefinition;
  public worker?: Employee;

  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly type: StationType
  ) {}

  assignRecipe(recipe: RecipeDefinition): void {
    if (recipe.station !== this.type) {
      throw new Error(`Recipe ${recipe.id} requires station ${recipe.station}, got ${this.type}`);
    }
    if (this.recipe?.id !== recipe.id) {
      this.recipe = recipe;
      this.timer = 0;
    }
  }

  insertItem(stack: ItemStack): void {
    if (stack.qty <= 0) return;
    const existing = this.input.find(
      (s) =>
        s.itemId === stack.itemId &&
        s.stats?.quality === stack.stats?.quality &&
        s.stats?.purity === stack.stats?.purity &&
        s.stats?.strength === stack.stats?.strength
    );
    if (existing) {
      existing.qty += stack.qty;
    } else {
      this.input.push({
        itemId: stack.itemId,
        qty: stack.qty,
        stats: stack.stats ? { ...stack.stats } : undefined
      });
    }
  }

  getInputCount(itemId: string): number {
    return this.input.reduce((sum, s) => (s.itemId === itemId ? sum + s.qty : sum), 0);
  }

  hasInputs(): boolean {
    if (!this.recipe) return false;
    return this.recipe.inputs.every((req) => this.getInputCount(req.itemId) >= req.qty);
  }

  getProgress(): number {
    if (!this.recipe || this.recipe.durationSeconds <= 0) return 0;
    return Math.min(1, this.timer / this.recipe.durationSeconds);
  }

  isRunning(): boolean {
    return Boolean(this.recipe && this.hasInputs());
  }

  update(dt: number): boolean {
    if (!this.recipe || !this.hasInputs() || dt <= 0) return false;

    const speedMultiplier = this.worker?.speed ?? 1;
    this.timer += dt * speedMultiplier;

    if (this.timer < this.recipe.durationSeconds) return false;

    this.timer -= this.recipe.durationSeconds;
    const consumedStats = this.consumeRecipeInputs(this.recipe);
    const outStats = this.computeOutputStats(consumedStats, this.recipe);

    this.output.push({
      itemId: this.recipe.output.itemId,
      qty: this.recipe.output.qty,
      stats: outStats
    });

    if (!this.hasInputs()) {
      this.timer = 0;
    }
    return true;
  }

  collectAllOutput(): ItemStack[] {
    const collected = this.output;
    this.output = [];
    return collected;
  }

  private consumeRecipeInputs(recipe: RecipeDefinition): BatchStats[] {
    const statsList: BatchStats[] = [];

    for (const req of recipe.inputs) {
      let remaining = req.qty;
      for (let i = 0; i < this.input.length && remaining > 0; i++) {
        const stack = this.input[i];
        if (stack.itemId !== req.itemId) continue;
        const take = Math.min(stack.qty, remaining);
        if (stack.stats) {
          statsList.push(stack.stats);
        }
        stack.qty -= take;
        remaining -= take;
        if (stack.qty === 0) {
          this.input.splice(i, 1);
          i--;
        }
      }
    }

    return statsList;
  }

  private computeOutputStats(inputStats: BatchStats[], recipe: RecipeDefinition): BatchStats {
    const base: BatchStats =
      inputStats.length > 0
        ? {
            quality:
              inputStats.reduce((s, st) => s + st.quality, 0) / inputStats.length,
            purity:
              inputStats.reduce((s, st) => s + st.purity, 0) / inputStats.length,
            strength:
              inputStats.reduce((s, st) => s + st.strength, 0) / inputStats.length,
            label: inputStats.find((st) => st.label)?.label
          }
        : { quality: 50, purity: 50, strength: 45 };

    const workerBonus = this.worker ? (this.worker.skill - 1) * 5 : 0;

    return {
      quality: clampStat(base.quality + (recipe.qualityBonus ?? 5) + workerBonus),
      purity: clampStat(base.purity + (recipe.purityBonus ?? 5) + workerBonus),
      strength: clampStat(base.strength + (recipe.strengthBonus ?? 0)),
      label: base.label
    };
  }
}
