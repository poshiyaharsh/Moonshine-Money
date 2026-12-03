export type ItemCategory = 'ingredient' | 'flavoring' | 'packaging' | 'intermediate' | 'spirit';

export type StationType =
  | 'mash_tub'
  | 'fermenter'
  | 'still'
  | 'barrel_rack'
  | 'bottling_table';

export interface ItemDefinition {
  id: string;
  name: string;
  category: ItemCategory;
  stackSize: number;
  baseValue: number;
}

export interface BatchStats {
  quality: number;
  purity: number;
  strength: number;
  label?: string;
}

export interface ItemStack {
  itemId: string;
  qty: number;
  stats?: BatchStats;
}

export interface RecipeIngredient {
  itemId: string;
  qty: number;
}

export interface RecipeDefinition {
  id: string;
  station: StationType;
  inputs: RecipeIngredient[];
  output: RecipeIngredient;
  durationSeconds: number;
  qualityBonus?: number;
  purityBonus?: number;
  strengthBonus?: number;
}

export interface Employee {
  id: string;
  name: string;
  role: 'brewer' | 'bottler' | 'runner' | 'driver' | 'lookout';
  speed: number;
  skill: number;
  loyalty: number;
  wage: number;
}
