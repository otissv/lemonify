import type { Page } from '@/features/lists/list-query'
import type { ResultUsage, ResultView } from '@/features/results/result'

import { StreamedFile } from '../http/streamed-file.ts'
import type { ResultService } from '../services/result-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class ResultHandler {
  readonly #results: ResultService

  constructor(results: ResultService) {
    this.#results = results
  }

  list({ actor, query }: HandlerContext): Promise<Page<ResultView>> {
    return this.#results.list(actor, query)
  }

  usage({ actor }: HandlerContext): Promise<ResultUsage> {
    return this.#results.usage(actor)
  }

  async file({ actor, params }: ItemContext): Promise<StreamedFile> {
    const { fileName, ...file } = await this.#results.open(actor, params.id)
    return new StreamedFile({ ...file, downloadAs: fileName, immutable: false })
  }

  delete({ actor, params }: ItemContext): Promise<void> {
    return this.#results.delete(actor, params.id)
  }
}
