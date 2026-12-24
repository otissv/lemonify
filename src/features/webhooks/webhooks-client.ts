import { appApi } from '@/features/api/app-api'
import type { PagePlace } from '@/features/lists/list-pager'
import type { Page } from '@/features/lists/list-query'
import type {
  DeliveryView,
  MadeWebhook,
  NewWebhook,
  WebhookView,
} from '@/features/webhooks/webhook'

/** The website's calls to the webhooks of the API. */

export function listWebhooks(signal?: AbortSignal): Promise<WebhookView[]> {
  return appApi.webhooks.list(undefined, { signal })
}

export function createWebhook(body: NewWebhook): Promise<MadeWebhook> {
  return appApi.webhooks.create({ body })
}

export async function removeWebhook(id: string): Promise<void> {
  await appApi.webhooks.remove({ params: { id } })
}

export function turnOnWebhook(id: string): Promise<WebhookView> {
  return appApi.webhooks.turnOn({ params: { id } })
}

export function testWebhook(id: string): Promise<DeliveryView> {
  return appApi.webhooks.test({ params: { id } })
}

export function listDeliveries(
  id: string,
  query: PagePlace & { limit: number },
  signal?: AbortSignal,
): Promise<Page<DeliveryView>> {
  return appApi.webhooks.deliveries({ params: { id }, query }, { signal })
}
