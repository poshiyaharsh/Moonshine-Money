import type {
  BrewingItemDef,
  BrewingRecipeDef,
  BrewingSlotItem,
  BrewingStationDef,
  BrewingStationType,
  BrandTemplate,
  FlavorProfile,
  RecipeExtraModifier
} from './types';
import {
  validateBrandsData,
  validateItemsData,
  validateRecipesData,
  validateStationsData
} from './types';

export interface ValidationResult {
  valid: boolean;
  reason?: string;
  matchedExtras: RecipeExtraModifier[];
}

/**
 * Registry and validator for data-driven brewing items, recipes, stations, and brands.
 */
export class RecipeSystem {
  private readonly items = new Map<string, BrewingItemDef>();
  private readonly recipes = new Map<string, BrewingRecipeDef>();
  private readonly stations = new Map<BrewingStationType, BrewingStationDef>();
  private readonly brands = new Map<string, BrandTemplate>();

  /**
   * Loads and validates JSON definitions into lookup maps.
   */
  constructor(
    rawItems: unknown,
    rawRecipes: unknown,
    rawStations: unknown,
    rawBrands: unknown
  ) {
    const itemsFile = validateItemsData(rawItems);
    const recipesFile = validateRecipesData(rawRecipes);
    const stationsFile = validateStationsData(rawStations);
    const brandsFile = validateBrandsData(rawBrands);

    for (const item of itemsFile.items) this.items.set(item.id, item);
    for (const recipe of recipesFile.recipes) this.recipes.set(recipe.id, recipe);
    for (const st of stationsFile.stations) this.stations.set(st.id, st);
    for (const br of brandsFile.brands) this.brands.set(br.id, br);
  }

  /** Returns an item definition by id. */
  getItem(id: string): BrewingItemDef | undefined {
    return this.items.get(id);
  }

  /** Returns all item definitions. */
  getAllItems(): BrewingItemDef[] {
    return Array.from(this.items.values());
  }

  /** Returns a recipe definition by id. */
  getRecipe(id: string): BrewingRecipeDef | undefined {
    return this.recipes.get(id);
  }

  /** Returns all recipes supported by the given station type. */
  getRecipesForStation(stationType: BrewingStationType): BrewingRecipeDef[] {
    return Array.from(this.recipes.values()).filter((r) => r.stationType === stationType);
  }

  /** Returns a station definition by type. */
  getStationDef(type: BrewingStationType): BrewingStationDef | undefined {
    return this.stations.get(type);
  }

  /** Returns all brand templates. */
  getAllBrands(): BrandTemplate[] {
    return Array.from(this.brands.values());
  }

  /** Returns a brand template by id. */
  getBrand(id: string): BrandTemplate | undefined {
    return this.brands.get(id);
  }

  /**
   * Validates whether the provided station input slots satisfy all required recipe inputs and minQuality.
   */
  validateInputs(
    recipe: BrewingRecipeDef,
    slots: ReadonlyArray<BrewingSlotItem | null>
  ): ValidationResult {
    for (const req of recipe.inputs) {
      let count = 0;
      for (const slot of slots) {
        if (!slot || slot.itemId !== req.itemId) continue;
        if (slot.quality < req.minQuality) {
          return {
            valid: false,
            reason: `${this.getItem(req.itemId)?.name ?? req.itemId} quality below ${req.minQuality}`,
            matchedExtras: []
          };
        }
        count += slot.qty;
      }
      if (count < req.amount) {
        return {
          valid: false,
          reason: `Missing ${this.getItem(req.itemId)?.name ?? req.itemId} (${count}/${req.amount})`,
          matchedExtras: []
        };
      }
    }

    const matchedExtras: RecipeExtraModifier[] = [];
    for (const extra of recipe.optionalExtras) {
      const hasExtra = slots.some((s) => s && s.itemId === extra.itemId && s.qty > 0);
      if (hasExtra) matchedExtras.push(extra);
    }

    return { valid: true, matchedExtras };
  }

  /**
   * Resolves flavor profile and variant name from matched optional extras.
   */
  resolveVariant(
    baseFlavor: FlavorProfile,
    extras: readonly RecipeExtraModifier[]
  ): { flavor: FlavorProfile; variantName?: string; qualityBonus: number } {
    if (extras.length === 0) {
      return { flavor: baseFlavor, qualityBonus: 0 };
    }
    const last = extras[extras.length - 1];
    const qualityBonus = extras.reduce((sum, e) => sum + e.qualityBonus, 0);
    return {
      flavor: last.flavorShift,
      variantName: last.variantName,
      qualityBonus
    };
  }
}
