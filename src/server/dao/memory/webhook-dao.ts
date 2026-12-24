import { DeliveryState } from '@/features/webhooks/webhook'

import type { PageRequest } from '../../lists/page.ts'
import type {
  ClaimRequest,
  DeliveryRecord,
  DueDelivery,
  NewDelivery,
  WebhookDao,
  WebhookRecord,
} from '../webhook-dao.ts'
import { pageItems } from './page-rows.ts'

export class MemoryWebhookDao implements WebhookDao {
  readonly #webhooks = new Map<string, WebhookRecord>()
  readonly #deliveries = new Map<string, DeliveryRecord>()

  async insert(record: WebhookRecord, most: number): Promise<boolean> {
    if (this.#ownedBy(record.ownerId).length >= most) return false
    this.#webhooks.set(record.id, record)
    return true
  }

  async listByOwner(ownerId: string): Promise<WebhookRecord[]> {
    return this.#ownedBy(ownerId).sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    )
  }

  async find(ownerId: string, id: string): Promise<WebhookRecord | null> {
    const record = this.#webhooks.get(id)
    return record?.ownerId === ownerId ? record : null
  }

  async delete(ownerId: string, id: string): Promise<WebhookRecord | null> {
    const record = await this.find(ownerId, id)
    if (record === null) return null
    this.#webhooks.delete(id)
    for (const delivery of [...this.#deliveries.values()]) {
      if (delivery.webhookId === id) this.#deliveries.delete(delivery.id)
    }
    return record
  }

  async turnOn(ownerId: string, id: string): Promise<WebhookRecord | null> {
    const record = await this.find(ownerId, id)
    if (record === null) return null
    const on = { ...record, turnedOffAt: null }
    this.#webhooks.set(id, on)
    return on
  }

  async turnOff(id: string, now: string): Promise<boolean> {
    const record = this.#webhooks.get(id)
    if (record === undefined || record.turnedOffAt !== null) return false
    this.#webhooks.set(id, { ...record, turnedOffAt: now })
    return true
  }

  async addDelivery(delivery: NewDelivery): Promise<DeliveryRecord> {
    const record: DeliveryRecord = {
      ...delivery,
      state: DeliveryState.Waiting,
      attempts: 0,
      nextAttemptAt: delivery.createdAt,
      problem: null,
      finishedAt: null,
    }
    this.#deliveries.set(record.id, record)
    return record
  }

  async listDeliveries(
    webhookId: string,
    request: PageRequest,
  ): Promise<DeliveryRecord[]> {
    return pageItems(
      [...this.#deliveries.values()].filter(
        (delivery) => delivery.webhookId === webhookId,
      ),
      ({ id, createdAt }) => ({ key: createdAt, id }),
      request,
    )
  }

  async claimDue(request: ClaimRequest): Promise<DueDelivery[]> {
    const { now, leaseUntil, limit, except } = request
    const claimed: DueDelivery[] = []
    for (const webhook of this.#webhooks.values()) {
      if (claimed.length === limit) break
      if (webhook.turnedOffAt !== null || except.includes(webhook.id)) continue
      const delivery = this.#longestDue(webhook.id, now)
      if (delivery === undefined) continue
      const attempts = delivery.attempts + 1
      this.#change(delivery.id, { attempts, nextAttemptAt: leaseUntil })
      const { id, type, body, createdAt } = delivery
      claimed.push({ id, type, body, createdAt, attempts, webhook })
    }
    return claimed
  }

  async markDelivered(id: string, now: string): Promise<void> {
    const delivery = this.#change(id, {
      state: DeliveryState.Delivered,
      nextAttemptAt: null,
      problem: null,
      finishedAt: now,
    })
    const webhook = this.#webhooks.get(delivery?.webhookId ?? '')
    if (webhook === undefined) return
    this.#webhooks.set(webhook.id, { ...webhook, lastDeliveredAt: now })
  }

  async markFailed(
    id: string,
    { problem, nextAttemptAt, now }: Parameters<WebhookDao['markFailed']>[1],
  ): Promise<void> {
    const isOver = nextAttemptAt === null
    this.#change(id, {
      problem,
      nextAttemptAt,
      state: isOver ? DeliveryState.Failed : DeliveryState.Waiting,
      finishedAt: isOver ? now : null,
    })
  }

  async deleteDeliveriesBefore(cutoff: string): Promise<number> {
    let gone = 0
    for (const { id, createdAt } of [...this.#deliveries.values()]) {
      if (createdAt >= cutoff) continue
      this.#deliveries.delete(id)
      gone += 1
    }
    return gone
  }

  #ownedBy(ownerId: string): WebhookRecord[] {
    return [...this.#webhooks.values()].filter(
      (record) => record.ownerId === ownerId,
    )
  }

  #longestDue(webhookId: string, now: string): DeliveryRecord | undefined {
    let found: DeliveryRecord | undefined
    for (const delivery of this.#deliveries.values()) {
      const { nextAttemptAt } = delivery
      if (delivery.webhookId !== webhookId) continue
      if (nextAttemptAt === null || nextAttemptAt > now) continue
      if (found !== undefined && nextAttemptAt >= (found.nextAttemptAt ?? ''))
        continue
      found = delivery
    }
    return found
  }

  #change(
    id: string,
    changes: Partial<DeliveryRecord>,
  ): DeliveryRecord | undefined {
    const delivery = this.#deliveries.get(id)
    if (delivery === undefined) return undefined
    const changed = { ...delivery, ...changes }
    this.#deliveries.set(id, changed)
    return changed
  }
}
