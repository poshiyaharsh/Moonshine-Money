import type { BatchData, BatchIngredientRecord, FlavorProfile } from './types';

let batchCounter = 1;

/**
 * Creates a new BatchData record with clamped stats and unique id.
 */
export function createBatch(params: {
  type: string;
  variantName?: string;
  ingredients: BatchIngredientRecord[];
  purity: number;
  strength: number;
  flavorProfile: FlavorProfile;
  qualityScore: number;
  ageDays?: number;
  contaminated?: boolean;
  badBatch?: boolean;
  brandId?: string;
  brandName?: string;
}): BatchData {
  const purity = Math.max(0, Math.min(100, Math.round(params.purity)));
  const qualityScore = Math.max(0, Math.min(100, Math.round(params.qualityScore)));
  const contaminated = Boolean(params.contaminated);
  const badBatch = params.badBatch ?? (contaminated || purity < 30 || qualityScore < 28);

  return {
    id: `batch_${Date.now().toString(36)}_${batchCounter++}`,
    type: params.type,
    variantName: params.variantName,
    ingredients: params.ingredients.map((i) => ({ ...i })),
    purity,
    strength: Math.max(0, Math.min(95, Number(params.strength.toFixed(1)))),
    flavorProfile: params.flavorProfile,
    qualityScore,
    ageDays: params.ageDays ?? 0,
    contaminated,
    badBatch,
    brandId: params.brandId,
    brandName: params.brandName
  };
}
