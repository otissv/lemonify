import type { CaptionView } from '@/features/sources/caption'

import type { CaptionService } from '../services/caption-service.ts'
import type { ItemContext } from './handler-context.ts'

export class CaptionHandler {
  readonly #captions: CaptionService

  constructor(captions: CaptionService) {
    this.#captions = captions
  }

  get({ actor, params }: ItemContext): Promise<CaptionView> {
    return this.#captions.caption(actor, params.id)
  }

  write({ actor, params, body }: ItemContext): Promise<CaptionView> {
    return this.#captions.write(actor, params.id, body)
  }
}
