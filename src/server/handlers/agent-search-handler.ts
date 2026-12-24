import type { ImageSearchPage } from '@/features/sources/search-match'

import type { SearchService } from '../services/search-service.ts'
import type { HandlerContext } from './handler-context.ts'

/** Finds images by words and by meaning, for agents. */
export class AgentSearchHandler {
  readonly #search: SearchService

  constructor(search: SearchService) {
    this.#search = search
  }

  find({ actor, query, signal }: HandlerContext): Promise<ImageSearchPage> {
    return this.#search.search(actor, query, signal)
  }
}
