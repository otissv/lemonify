import type { SourceSummary } from '@/features/documents/document'
import type { NamedItem } from '@/features/pipeline/named-item'
import type { DeletedImages } from '@/features/sources/deleted-images'
import type { ImagePage } from '@/features/sources/search-match'

import { StreamedFile } from '../http/streamed-file.ts'
import { receivedUpload } from '../http/upload-guard.ts'
import type { SourceService } from '../services/source-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class SourceHandler {
  readonly #sources: SourceService

  constructor(sources: SourceService) {
    this.#sources = sources
  }

  list({ actor, query }: HandlerContext): Promise<ImagePage> {
    return this.#sources.list(actor, query)
  }

  upload({
    actor,
    headers = {},
    body,
  }: HandlerContext): Promise<SourceSummary> {
    return this.#sources.receive(actor, receivedUpload(headers, body))
  }

  delete({ actor, body, signal }: HandlerContext): Promise<DeletedImages> {
    return this.#sources.delete(actor, body, signal)
  }

  get({ actor, params }: ItemContext): Promise<SourceSummary> {
    return this.#sources.summary(actor, params.id)
  }

  async file({ actor, params }: ItemContext): Promise<StreamedFile> {
    const opened = await this.#sources.open(actor, params.id)
    return new StreamedFile({ ...opened, immutable: true })
  }

  lookUp({ actor, query }: HandlerContext): Promise<SourceSummary[]> {
    return this.#sources.lookUp(actor, query)
  }

  usage({ actor, params }: ItemContext): Promise<NamedItem[]> {
    return this.#sources.usage(actor, params.id)
  }
}
