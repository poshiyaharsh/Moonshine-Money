import type { ItemDefinition, RecipeDefinition, StationType } from './types';

export interface ItemsFile {
  version: number;
  items: ItemDefinition[];
}

export interface RecipesFile {
  version: number;
  recipes: RecipeDefinition[];
}

/**
 * Central registry for mod-friendly JSON game data.
 */
export class GameDataRegistry {
  private items = new Map<string, ItemDefinition>();
  private recipes = new Map<string, RecipeDefinition>();

  constructor(itemsData: ItemsFile, recipesData: RecipesFile) {
    for (const item of itemsData.items) {
      this.items.set(item.id, item);
    }
    for (const recipe of recipesData.recipes) {
      this.recipes.set(recipe.id, recipe);
    }
  }

  getItem(id: string): ItemDefinition | undefined {
    return this.items.get(id);
  }

  getAllItems(): ItemDefinition[] {
    return Array.from(this.items.values());
  }

  getRecipe(id: string): RecipeDefinition | undefined {
    return this.recipes.get(id);
  }

  getRecipesForStation(station: StationType): RecipeDefinition[] {
    return Array.from(this.recipes.values()).filter((r) => r.station === station);
  }
}
