import type { ApiKeyView, MadeApiKey } from '@/features/api-keys/api-key'

import type { ApiKeyService } from '../services/api-key-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class ApiKeyHandler {
  readonly #keys: ApiKeyService

  constructor(keys: ApiKeyService) {
    this.#keys = keys
  }

  list({ actor }: HandlerContext): Promise<ApiKeyView[]> {
    return this.#keys.list(actor)
  }

  create({ actor, body }: HandlerContext): Promise<MadeApiKey> {
    return this.#keys.create(actor, body)
  }

  cancel({ actor, params }: ItemContext): Promise<void> {
    return this.#keys.cancel(actor, params.id)
  }
}
