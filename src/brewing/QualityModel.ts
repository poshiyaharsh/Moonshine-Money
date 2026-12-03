import type { BatchData } from './types';

export interface QualityBreakdown {
  ingredientAvg: number;
  purity: number;
  tempAccuracy: number;
  fermentAccuracy: number;
  agingBonus: number;
  qualityScore: number;
  badBatch: boolean;
}

export type AccidentOutcome =
  | { kind: 'none' }
  | { kind: 'spoiled_batch'; reason: string }
  | { kind: 'leaking_still'; reason: string }
  | { kind: 'small_fire'; reason: string };

/**
 * Pure quality formula:
 * quality = ingredientAvg*0.35 + purity*0.30 + tempAccuracy*0.15 + fermentAccuracy*0.10 + agingBonus*0.10
 */
export function calculateQualityScore(input: {
  ingredientAvg: number;
  purity: number;
  tempAccuracy: number;
  fermentAccuracy: number;
  agingBonus: number;
  contaminated?: boolean;
}): QualityBreakdown {
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  const ingredientAvg = clamp(input.ingredientAvg);
  const purity = clamp(input.purity);
  const tempAccuracy = clamp(input.tempAccuracy);
  const fermentAccuracy = clamp(input.fermentAccuracy);
  const agingBonus = clamp(input.agingBonus);

  let raw =
    ingredientAvg * 0.35 +
    purity * 0.3 +
    tempAccuracy * 0.15 +
    fermentAccuracy * 0.1 +
    agingBonus * 0.1;

  if (input.contaminated) {
    raw *= 0.45;
  }

  const qualityScore = Math.round(clamp(raw));
  const badBatch = Boolean(input.contaminated || purity < 30 || qualityScore < 28);

  return {
    ingredientAvg,
    purity,
    tempAccuracy,
    fermentAccuracy,
    agingBonus,
    qualityScore,
    badBatch
  };
}

/**
 * Computes barrel aging bonus (0..100 scale) with diminishing returns over days and barrel modifier.
 */
export function computeBarrelAgingBonus(ageDays: number, barrelModifier = 1.0): number {
  if (ageDays <= 0) return 0;
  const curve = 100 * (1 - Math.exp(-0.28 * ageDays)) * barrelModifier;
  return Math.max(0, Math.min(100, Math.round(curve)));
}

/**
 * Computes final bottle sale price from base item price, batch quality/bad-batch penalty, and brand tier.
 */
export function computeBatchSalePrice(
  basePrice: number,
  batch?: BatchData,
  brandPriceTier = 1.0
): number {
  if (!batch) return Math.round(basePrice);
  const qualityMult = 0.6 + (batch.qualityScore / 100) * 0.9;
  const ageMult = 1 + Math.min(0.4, batch.ageDays * 0.04);
  const penalty = batch.badBatch ? 0.35 : 1.0;
  return Math.max(1, Math.round(basePrice * qualityMult * ageMult * brandPriceTier * penalty));
}

/**
 * Evaluates whether a brewing accident occurs based on recipe chance, temperature accuracy, and purity.
 */
export function evaluateAccident(
  baseAccidentChance: number,
  tempAccuracy: number,
  purity: number,
  roll: number
): AccidentOutcome {
  const tempRisk = tempAccuracy < 50 ? (50 - tempAccuracy) * 0.004 : 0;
  const purityRisk = purity < 40 ? (40 - purity) * 0.003 : 0;
  const totalRisk = Math.min(0.75, Math.max(0, baseAccidentChance + tempRisk + purityRisk));

  if (roll >= totalRisk) return { kind: 'none' };
  if (tempAccuracy < 45) {
    return { kind: 'small_fire', reason: 'Overheated still sparked a small cellar fire!' };
  }
  if (purity < 45) {
    return { kind: 'spoiled_batch', reason: 'Contaminated mash spoiled the batch!' };
  }
  return { kind: 'leaking_still', reason: 'Loose copper joint caused a leaking still!' };
}
