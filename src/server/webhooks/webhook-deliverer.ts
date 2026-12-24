import type { DueDelivery, WebhookDao } from '../dao/webhook-dao.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock } from '../domain/clock.ts'
import { repeat } from '../domain/repeating.ts'
import type { Repeating } from '../domain/repeating.ts'
import type { Logger } from '../http/logger.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import type { PostOutcome, WebhookPost } from './webhook-post.ts'
import { signatureOf } from './webhook-secret.ts'
import type { SecretBox } from './webhook-secret.ts'

const SECOND_MS = 1000
const MINUTE_MS = 60 * SECOND_MS
const HOUR_MS = 60 * MINUTE_MS

/** How long after each failure a message is sent again; after the last it is given up. */
export const RETRY_AFTER_MS = [
  5 * SECOND_MS,
  30 * SECOND_MS,
  2 * MINUTE_MS,
  10 * MINUTE_MS,
  HOUR_MS,
  6 * HOUR_MS,
  24 * HOUR_MS,
] as const

/** The most messages one server sends at once. */
export const SENT_AT_ONCE = 20
const LOOK_EVERY_MS = 2 * SECOND_MS
/** Longer than a message can take, so another server sends it only when this one is gone. */
const LEASE_MS = MINUTE_MS
/** What an app answers when it wants no more messages, ever. */
const GONE = 410
const BAD_SECRET =
  'Its secret could not be read. Remove this webhook and make another.'

type WebhookDelivererDependencies = {
  webhooks: WebhookDao
  post: WebhookPost
  secrets: Pick<SecretBox, 'open'>
  clock: Clock
  changes: ChangePublisher
  logger: Logger
}

/**
 * Sends the messages that are due. Several servers may do so at once: each
 * message is taken by one. An app gets one message at a time from each
 * server, so a slow one keeps nobody else waiting.
 */
export class WebhookDeliverer {
  readonly #deps: WebhookDelivererDependencies
  /** What is being sent, by webhook. */
  readonly #sending = new Map<string, Promise<void>>()
  #loop: Repeating | undefined

  constructor(deps: WebhookDelivererDependencies) {
    this.#deps = deps
  }

  /** Sends what is due from now on. */
  start(): void {
    this.#loop ??= repeat({
      name: 'Sending webhooks',
      everyMs: LOOK_EVERY_MS,
      logger: this.#deps.logger,
      work: () => this.sendDue(),
    })
    this.#loop.now()
  }

  /** Sends no more, and waits for what is being sent. */
  async stop(): Promise<void> {
    await this.#loop?.stop()
    await this.settled()
  }

  /** Starts to send what is due, without waiting for the answers. */
  async sendDue(): Promise<void> {
    const limit = SENT_AT_ONCE - this.#sending.size
    if (limit <= 0) return
    const { webhooks, clock } = this.#deps
    const now = clock.now()
    const due = await webhooks.claimDue({
      now: now.toISOString(),
      leaseUntil: this.#later(LEASE_MS),
      limit,
      except: [...this.#sending.keys()],
    })
    for (const delivery of due) {
      const { id } = delivery.webhook
      const sending = this.#send(delivery).finally(() => {
        this.#sending.delete(id)
        this.#loop?.now()
      })
      this.#sending.set(id, sending)
    }
  }

  /** Waits for what is being sent. */
  async settled(): Promise<void> {
    await Promise.all(this.#sending.values())
  }

  #later(ms: number): string {
    return new Date(this.#deps.clock.now().getTime() + ms).toISOString()
  }

  /** Never fails: a message whose result could not be kept is sent again when its lease ends. */
  async #send(delivery: DueDelivery): Promise<void> {
    const { post, changes, logger } = this.#deps
    const { id, body, webhook } = delivery
    try {
      const headers = this.#headersOf(delivery)
      if (headers === null) await this.#giveUp(delivery, BAD_SECRET)
      else {
        await this.#keep(delivery, await post.post(webhook.url, headers, body))
      }
      changes.publish(webhook.ownerId, { type: 'webhooks.changed' })
    } catch (error) {
      logger.error('What became of a webhook message could not be kept', {
        deliveryId: id,
        webhookId: webhook.id,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** Null when the secret cannot be read: the app could not tell that such a message is from here. */
  #headersOf({
    id,
    body,
    webhook,
  }: DueDelivery): Record<string, string> | null {
    const { secrets, clock, logger } = this.#deps
    const timestamp = Math.floor(clock.now().getTime() / SECOND_MS)
    try {
      const secret = secrets.open(webhook.sealedSecret, webhook.id)
      return {
        'webhook-id': id,
        'webhook-timestamp': String(timestamp),
        'webhook-signature': signatureOf(secret, { id, timestamp, body }),
      }
    } catch (error) {
      logger.error('The secret of a webhook could not be read', {
        webhookId: webhook.id,
        detail: error instanceof Error ? error.message : String(error),
      })
      return null
    }
  }

  async #keep(delivery: DueDelivery, outcome: PostOutcome): Promise<void> {
    const { webhooks, clock } = this.#deps
    const { status, problem } = outcome
    if (problem === null) {
      await webhooks.markDelivered(delivery.id, isoNow(clock))
      return
    }
    if (status === GONE) return this.#giveUp(delivery, problem)
    const wait = RETRY_AFTER_MS[delivery.attempts - 1]
    if (wait !== undefined) {
      const nextAttemptAt = this.#later(wait)
      const now = isoNow(clock)
      await webhooks.markFailed(delivery.id, { problem, nextAttemptAt, now })
      return
    }
    const { lastDeliveredAt } = delivery.webhook
    const isWorking =
      lastDeliveredAt !== null && lastDeliveredAt > delivery.createdAt
    if (isWorking) await this.#fail(delivery, problem)
    else await this.#giveUp(delivery, problem)
  }

  async #fail({ id }: DueDelivery, problem: string): Promise<void> {
    const { webhooks, clock } = this.#deps
    const now = isoNow(clock)
    await webhooks.markFailed(id, { problem, nextAttemptAt: null, now })
  }

  /** Sends the webhook nothing more until its person turns it on. */
  async #giveUp(delivery: DueDelivery, problem: string): Promise<void> {
    const { webhooks, clock } = this.#deps
    await this.#fail(delivery, problem)
    await webhooks.turnOff(delivery.webhook.id, isoNow(clock))
  }
}
