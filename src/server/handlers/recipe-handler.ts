import type { RecipeView } from '@/features/luts/recipe-view'

import type { RecipeService } from '../services/recipe-service.ts'
import type { ItemContext } from './handler-context.ts'

export class RecipeHandler {
  readonly #recipes: RecipeService

  constructor(recipes: RecipeService) {
    this.#recipes = recipes
  }

  get({ actor, params }: ItemContext): Promise<RecipeView> {
    return this.#recipes.get(actor, params.id)
  }

  change({ actor, params, body }: ItemContext): Promise<RecipeView> {
    return this.#recipes.change(actor, params.id, body)
  }

  undo({ actor, params, body }: ItemContext): Promise<RecipeView> {
    return this.#recipes.undo(actor, params.id, body)
  }

  redo({ actor, params, body }: ItemContext): Promise<RecipeView> {
    return this.#recipes.redo(actor, params.id, body)
  }
}
