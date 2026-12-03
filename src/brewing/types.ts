export type BrewingItemType = 'ingredient' | 'intermediate' | 'product' | 'tool';

export type BrewingStationType =
  | 'mash_tub'
  | 'fermenter'
  | 'pot_still'
  | 'barrel_rack'
  | 'bottling_table'
  | 'labeling_table';

export type FlavorProfile = 'sweet' | 'spicy' | 'smooth' | 'harsh';

export type StationMachineState =
  | 'Idle'
  | 'Loaded'
  | 'Running'
  | 'Done'
  | 'Blocked'
  | 'Failed';

export interface BrewingItemDef {
  id: string;
  name: string;
  type: BrewingItemType;
  stackSize: number;
  basePrice: number;
  iconKey: string;
  description: string;
}

export interface RecipeInputReq {
  itemId: string;
  amount: number;
  minQuality: number;
}

export interface RecipeExtraModifier {
  itemId: string;
  flavorShift: FlavorProfile;
  qualityBonus: number;
  variantName: string;
}

export interface RecipeTuning {
  idealTemp: number;
  tempTolerance: number;
  basePurity: number;
  baseAbv: number;
  accidentChance: number;
}

export interface BrewingRecipeDef {
  id: string;
  name: string;
  stationType: BrewingStationType;
  inputs: RecipeInputReq[];
  optionalExtras: RecipeExtraModifier[];
  output: { itemId: string; amount: number };
  durationMinutes: number;
  requiredUnlock: string | null;
  tuning: RecipeTuning;
}

export interface StationUpgradeTier {
  tier: number;
  name: string;
  speedMult: number;
  cost: number;
}

export interface BrewingStationDef {
  id: BrewingStationType;
  name: string;
  inputSlots: number;
  outputSlots: number;
  supportedRecipes: string[];
  speed: number;
  noise: number;
  smoke: number;
  heatPerHour: number;
  upgradeTiers: StationUpgradeTier[];
}

export interface BrandTemplate {
  id: string;
  name: string;
  labelStyle: string;
  priceTier: number;
}

export interface BatchIngredientRecord {
  itemId: string;
  quality: number;
}

export interface BatchData {
  id: string;
  type: string;
  variantName?: string;
  ingredients: BatchIngredientRecord[];
  purity: number;
  strength: number;
  flavorProfile: FlavorProfile;
  qualityScore: number;
  ageDays: number;
  contaminated: boolean;
  badBatch: boolean;
  brandId?: string;
  brandName?: string;
}

export interface BrewingSlotItem {
  itemId: string;
  qty: number;
  quality: number;
  batch?: BatchData;
}

export interface WorkerHook {
  id: string;
  name: string;
  speedMultiplier: number;
  skillBonus: number;
}

/**
 * Validates parsed items.json structure at runtime and throws a clear error on malformed data.
 */
export function validateItemsData(raw: unknown): { version: number; items: BrewingItemDef[] } {
  const obj = raw as { version?: unknown; items?: unknown };
  if (!obj || typeof obj.version !== 'number' || !Array.isArray(obj.items)) {
    throw new Error('Invalid items.json: expected { version: number, items: [] }');
  }
  for (const it of obj.items) {
    if (!it || typeof it.id !== 'string' || typeof it.name !== 'string' || typeof it.basePrice !== 'number') {
      throw new Error(`Invalid item entry in items.json: ${JSON.stringify(it)}`);
    }
  }
  return obj as { version: number; items: BrewingItemDef[] };
}

/**
 * Validates parsed recipes.json structure at runtime.
 */
export function validateRecipesData(raw: unknown): { version: number; recipes: BrewingRecipeDef[] } {
  const obj = raw as { version?: unknown; recipes?: unknown };
  if (!obj || typeof obj.version !== 'number' || !Array.isArray(obj.recipes)) {
    throw new Error('Invalid recipes.json: expected { version: number, recipes: [] }');
  }
  for (const r of obj.recipes) {
    if (!r || typeof r.id !== 'string' || !Array.isArray(r.inputs) || !r.output || typeof r.durationMinutes !== 'number') {
      throw new Error(`Invalid recipe entry in recipes.json: ${JSON.stringify(r)}`);
    }
  }
  return obj as { version: number; recipes: BrewingRecipeDef[] };
}

/**
 * Validates parsed stations.json structure at runtime.
 */
export function validateStationsData(raw: unknown): { version: number; stations: BrewingStationDef[] } {
  const obj = raw as { version?: unknown; stations?: unknown };
  if (!obj || typeof obj.version !== 'number' || !Array.isArray(obj.stations)) {
    throw new Error('Invalid stations.json: expected { version: number, stations: [] }');
  }
  return obj as { version: number; stations: BrewingStationDef[] };
}

/**
 * Validates parsed brands.json structure at runtime.
 */
export function validateBrandsData(raw: unknown): { version: number; brands: BrandTemplate[] } {
  const obj = raw as { version?: unknown; brands?: unknown };
  if (!obj || typeof obj.version !== 'number' || !Array.isArray(obj.brands)) {
    throw new Error('Invalid brands.json: expected { version: number, brands: [] }');
  }
  return obj as { version: number; brands: BrandTemplate[] };
}
