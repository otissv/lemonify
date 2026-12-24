import { ActivityAction } from '@/features/activity/activity'
import type { Page } from '@/features/lists/list-query'
import {
  TEST_EVENT,
  deliveryListQuerySchema,
  newWebhookSchema,
} from '@/features/webhooks/webhook'
import type {
  DeliveryView,
  MadeWebhook,
  WebhookView,
} from '@/features/webhooks/webhook'

import type {
  DeliveryRecord,
  WebhookDao,
  WebhookRecord,
} from '../dao/webhook-dao.ts'
import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import {
  ConflictError,
  LimitError,
  NotFoundError,
  ValidationError,
} from '../errors.ts'
import { pageOf } from '../lists/page.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { testMessage } from '../webhooks/webhook-messages.ts'
import type { WebhookPost } from '../webhooks/webhook-post.ts'
import { createWebhookSecret } from '../webhooks/webhook-secret.ts'
import type { SecretBox } from '../webhooks/webhook-secret.ts'
import { checkedInput } from './checked-input.ts'

/** How many webhooks one person may have at once. */
export const MOST_WEBHOOKS = 10
const MILLISECONDS_PER_DAY = 86_400_000

const NOT_VALID = 'That webhook is not valid.'
const BAD_LIST = 'That is not a way to list messages.'
const MISSING = 'That webhook does not exist.'
const IS_OFF = 'That webhook is turned off. Turn it on first.'
const TOO_MANY = `You have ${MOST_WEBHOOKS} webhooks, the most one person may have. Remove one first.`

type WebhookServiceDependencies = {
  webhooks: WebhookDao
  post: Pick<WebhookPost, 'problemWith'>
  secrets: Pick<SecretBox, 'seal'>
  clock: Clock
  ids: IdGenerator
  /** Tells the person's open tabs that their webhooks changed. */
  changes: ChangePublisher
  activity: ActivityRecorder
}

function viewOf(record: WebhookRecord): WebhookView {
  const { ownerId: _owner, sealedSecret: _secret, ...view } = record
  return view
}

function deliveryViewOf(record: DeliveryRecord): DeliveryView {
  const { webhookId: _webhook, body: _body, ...view } = record
  return view
}

/** What is remembered of a webhook when it is gone: the rest of an address may hold a key. */
function factsOf({ id, url }: WebhookRecord): { id: string; name: string } {
  return { id, name: new URL(url).host }
}

/**
 * Where a person's apps are told that a job or run ended. What messages are
 * signed with is given once, when the webhook is made. The messages
 * themselves are sent by `WebhookDeliverer`.
 */
export class WebhookService {
  readonly #deps: WebhookServiceDependencies

  constructor(deps: WebhookServiceDependencies) {
    this.#deps = deps
  }

  async create({ userId }: Actor, input: unknown): Promise<MadeWebhook> {
    const { url, events } = checkedInput(newWebhookSchema, input, NOT_VALID)
    const { webhooks, post, secrets, clock, ids, activity } = this.#deps
    const problem = await post.problemWith(url)
    if (problem !== null) throw new ValidationError(problem, { field: 'url' })
    const id = ids.next()
    const secret = createWebhookSecret()
    const record: WebhookRecord = {
      id,
      ownerId: userId,
      url,
      events,
      sealedSecret: secrets.seal(secret, id),
      createdAt: isoNow(clock),
      lastDeliveredAt: null,
      turnedOffAt: null,
    }
    if (!(await webhooks.insert(record, MOST_WEBHOOKS))) {
      throw new LimitError(TOO_MANY)
    }
    this.#announce(userId)
    await activity.record(userId, {
      action: ActivityAction.WebhookMade,
      ...factsOf(record),
    })
    return { ...viewOf(record), secret }
  }

  /** The person's webhooks, newest first. */
  async list({ userId }: Actor): Promise<WebhookView[]> {
    return (await this.#deps.webhooks.listByOwner(userId)).map(viewOf)
  }

  /** Nothing more is sent to it, and its messages are forgotten. */
  async remove({ userId }: Actor, id: string): Promise<void> {
    const { webhooks, activity } = this.#deps
    const removed = await webhooks.delete(userId, id)
    if (removed === null) throw new NotFoundError(MISSING)
    this.#announce(userId)
    await activity.record(userId, {
      action: ActivityAction.WebhookRemoved,
      ...factsOf(removed),
    })
  }

  /** Sends to it again after it was turned off, starting with what was waiting. */
  async turnOn({ userId }: Actor, id: string): Promise<WebhookView> {
    const record = await this.#deps.webhooks.turnOn(userId, id)
    if (record === null) throw new NotFoundError(MISSING)
    this.#announce(userId)
    return viewOf(record)
  }

  /** Has a message sent that says only that it is a test. */
  async test(actor: Actor, id: string): Promise<DeliveryView> {
    const { webhooks, clock, ids } = this.#deps
    const webhook = await this.#owned(actor, id)
    if (webhook.turnedOffAt !== null) throw new ConflictError(IS_OFF)
    const createdAt = isoNow(clock)
    const delivery = await webhooks.addDelivery({
      id: ids.next(),
      webhookId: id,
      type: TEST_EVENT,
      subjectId: null,
      body: testMessage(id, createdAt),
      createdAt,
    })
    this.#announce(actor.userId)
    return deliveryViewOf(delivery)
  }

  /** A page of what was sent to a webhook, or will be. */
  async deliveries(
    actor: Actor,
    id: string,
    input: unknown = {},
  ): Promise<Page<DeliveryView>> {
    const query = checkedInput(deliveryListQuerySchema, input, BAD_LIST)
    await this.#owned(actor, id)
    const page = await pageOf(
      { ...query, q: '' },
      {
        descending: query.sort === 'newest',
        find: (request) => this.#deps.webhooks.listDeliveries(id, request),
        positionOf: ({ id: deliveryId, createdAt }) => ({
          key: createdAt,
          id: deliveryId,
        }),
      },
    )
    return { ...page, items: page.items.map(deliveryViewOf) }
  }

  /** Forgets messages older than this. */
  async sweep(retentionDays: number): Promise<number> {
    const { webhooks, clock } = this.#deps
    const cutoff = clock.now().getTime() - retentionDays * MILLISECONDS_PER_DAY
    return webhooks.deleteDeliveriesBefore(new Date(cutoff).toISOString())
  }

  #announce(userId: string): void {
    this.#deps.changes.publish(userId, { type: 'webhooks.changed' })
  }

  async #owned({ userId }: Actor, id: string): Promise<WebhookRecord> {
    const record = await this.#deps.webhooks.find(userId, id)
    if (record === null) throw new NotFoundError(MISSING)
    return record
  }
}
