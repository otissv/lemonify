import type {
  PictureTextView,
  TextScriptView,
} from '@/features/sources/picture-text'

import type { TextReadingService } from '../services/text-reading-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class TextReadingHandler {
  readonly #texts: TextReadingService

  constructor(texts: TextReadingService) {
    this.#texts = texts
  }

  get({ actor, params }: ItemContext): Promise<PictureTextView> {
    return this.#texts.text(actor, params.id)
  }

  script({ actor }: HandlerContext): Promise<TextScriptView> {
    return this.#texts.script(actor)
  }

  saveScript({ actor, body }: HandlerContext): Promise<TextScriptView> {
    return this.#texts.setScript(actor, body)
  }
}
