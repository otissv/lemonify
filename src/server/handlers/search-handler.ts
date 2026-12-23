import type {
  ImageSearchPage,
  SearchWaiting,
  SimilarImages,
} from '@/features/sources/search-match'

import type { SearchService } from '../services/search-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class SearchHandler {
  readonly #search: SearchService

  constructor(search: SearchService) {
    this.#search = search
  }

  search({ actor, query, signal }: HandlerContext): Promise<ImageSearchPage> {
    return this.#search.search(actor, query, signal)
  }

  similar({ actor, params }: ItemContext): Promise<SimilarImages> {
    return this.#search.similar(actor, params.id)
  }

  waiting({ actor }: HandlerContext): Promise<SearchWaiting> {
    return this.#search.waiting(actor)
  }
}
