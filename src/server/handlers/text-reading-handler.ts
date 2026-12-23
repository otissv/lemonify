import type { PictureTextView } from '@/features/sources/picture-text'

import type { TextReadingService } from '../services/text-reading-service.ts'
import type { ItemContext } from './handler-context.ts'

export class TextReadingHandler {
  readonly #texts: TextReadingService

  constructor(texts: TextReadingService) {
    this.#texts = texts
  }

  get({ actor, params }: ItemContext): Promise<PictureTextView> {
    return this.#texts.text(actor, params.id)
  }
}
