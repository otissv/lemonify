import type { Page } from '@/features/lists/list-query'
import type {
  DeliveryView,
  MadeWebhook,
  WebhookView,
} from '@/features/webhooks/webhook'

import type { WebhookService } from '../services/webhook-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class WebhookHandler {
  readonly #webhooks: WebhookService

  constructor(webhooks: WebhookService) {
    this.#webhooks = webhooks
  }

  list({ actor }: HandlerContext): Promise<WebhookView[]> {
    return this.#webhooks.list(actor)
  }

  create({ actor, body }: HandlerContext): Promise<MadeWebhook> {
    return this.#webhooks.create(actor, body)
  }

  remove({ actor, params }: ItemContext): Promise<void> {
    return this.#webhooks.remove(actor, params.id)
  }

  turnOn({ actor, params }: ItemContext): Promise<WebhookView> {
    return this.#webhooks.turnOn(actor, params.id)
  }

  test({ actor, params }: ItemContext): Promise<DeliveryView> {
    return this.#webhooks.test(actor, params.id)
  }

  deliveries({
    actor,
    params,
    query,
  }: ItemContext): Promise<Page<DeliveryView>> {
    return this.#webhooks.deliveries(actor, params.id, query)
  }
}
