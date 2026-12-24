import type { SourceSummary } from '@/features/documents/document'
import type { ImagePage } from '@/features/sources/search-match'

import type { Actor } from '../domain/actor.ts'
import type { SourceService } from '../services/source-service.ts'
import { bytesOf } from './base64.ts'
import type { HandlerContext } from './handler-context.ts'

type NewImage = { actor: Actor; fileName: string; data: string }

/** The images of the library as agents ask for them. */
export class AgentImageHandler {
  readonly #images: SourceService

  constructor(images: SourceService) {
    this.#images = images
  }

  list({ actor, query }: HandlerContext): Promise<ImagePage> {
    return this.#images.list(actor, query)
  }

  /** The image comes in base64, as an agent sends a file. */
  add({ actor, fileName, data }: NewImage): Promise<SourceSummary> {
    return this.#images.upload(actor, bytesOf(data), fileName)
  }
}
