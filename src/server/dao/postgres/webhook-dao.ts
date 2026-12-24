import { randomUUID } from 'node:crypto'

import type { Knex } from 'knex'
import { z } from 'zod'

import { DeliveryState, WebhookEvent } from '@/features/webhooks/webhook'
import type { DeliveryType } from '@/features/webhooks/webhook'

import { DataIntegrityError } from '../../errors.ts'
import type { PageRequest } from '../../lists/page.ts'
import type {
  ClaimRequest,
  DeliveryRecord,
  DueDelivery,
  NewDelivery,
  WebhookDao,
  WebhookNews,
  WebhookRecord,
} from '../webhook-dao.ts'
import { pageRows } from './page-rows.ts'

type WebhookRow = {
  id: string
  owner_id: string
  url: string
  events: string
  sealed_secret: string
  created_at: string
  last_delivered_at: string | null
  turned_off_at: string | null
}

type DeliveryRow = {
  id: string
  webhook_id: string
  type: DeliveryType
  subject_id: string | null
  body: string
  state: DeliveryState
  attempts: number
  created_at: string
  next_attempt_at: string | null
  problem: string | null
  finished_at: string | null
}

type DueRow = Pick<
  DeliveryRow,
  'id' | 'type' | 'body' | 'attempts' | 'created_at'
> &
  Pick<
    WebhookRow,
    'owner_id' | 'url' | 'sealed_secret' | 'last_delivered_at'
  > & { webhook_id: string }

const UNREADABLE = 'What a webhook asked to be told could not be read.'
const eventsSchema = z.array(z.enum(WebhookEvent))

function parseEvents(text: string): WebhookEvent[] {
  try {
    return eventsSchema.parse(JSON.parse(text))
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE, { cause: error })
  }
}

function toWebhook(row: WebhookRow): WebhookRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    url: row.url,
    events: parseEvents(row.events),
    sealedSecret: row.sealed_secret,
    createdAt: row.created_at,
    lastDeliveredAt: row.last_delivered_at,
    turnedOffAt: row.turned_off_at,
  }
}

function toDelivery(row: DeliveryRow): DeliveryRecord {
  return {
    id: row.id,
    webhookId: row.webhook_id,
    type: row.type,
    subjectId: row.subject_id,
    body: row.body,
    state: row.state,
    attempts: row.attempts,
    createdAt: row.created_at,
    nextAttemptAt: row.next_attempt_at,
    problem: row.problem,
    finishedAt: row.finished_at,
  }
}

function toDue(row: DueRow): DueDelivery {
  return {
    id: row.id,
    type: row.type,
    body: row.body,
    attempts: row.attempts,
    createdAt: row.created_at,
    webhook: {
      id: row.webhook_id,
      ownerId: row.owner_id,
      url: row.url,
      sealedSecret: row.sealed_secret,
      lastDeliveredAt: row.last_delivered_at,
    },
  }
}

function newRow(delivery: NewDelivery): DeliveryRow {
  return {
    id: delivery.id,
    webhook_id: delivery.webhookId,
    type: delivery.type,
    subject_id: delivery.subjectId,
    body: delivery.body,
    state: DeliveryState.Waiting,
    attempts: 0,
    created_at: delivery.createdAt,
    next_attempt_at: delivery.createdAt,
    problem: null,
    finished_at: null,
  }
}

/**
 * Keeps a message for each of the owner's webhooks that asked for such news.
 * Run in the transaction of what it tells about: either both are kept or
 * neither is.
 */
export async function addWebhookNews(
  transaction: Knex.Transaction,
  { ownerId, type, subjectId, body, at }: WebhookNews,
): Promise<void> {
  const webhooks: Array<{ id: string }> = await transaction('webhooks')
    .where({ owner_id: ownerId })
    .whereNull('turned_off_at')
    .whereRaw('jsonb_exists(events, ?)', [type])
    // One deleted meanwhile must not undo what the news is about.
    .forKeyShare()
    .select('id')
  if (webhooks.length === 0) return
  await transaction('webhook_deliveries').insert(
    webhooks.map((webhook) =>
      newRow({
        id: randomUUID(),
        webhookId: webhook.id,
        type,
        subjectId,
        body,
        createdAt: at,
      }),
    ),
  )
}

/**
 * The longest due message of each webhook, locked, and passed over when
 * another server has it already.
 */
const DUE = `
  SELECT due.id
  FROM webhooks
  CROSS JOIN LATERAL (
    SELECT id
    FROM webhook_deliveries
    WHERE webhook_id = webhooks.id AND next_attempt_at <= :now
    ORDER BY next_attempt_at, id
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  ) AS due
  WHERE webhooks.turned_off_at IS NULL
    AND NOT (webhooks.id = ANY(:except))
    AND EXISTS (
      SELECT 1 FROM webhook_deliveries
      WHERE webhook_id = webhooks.id AND next_attempt_at <= :now
    )
  LIMIT :limit`

export class PostgresWebhookDao implements WebhookDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  /** Holds the owner's row while it counts, so two at once are counted one after the other. */
  async insert(record: WebhookRecord, most: number): Promise<boolean> {
    return this.#database.transaction(async (trx) => {
      await trx('user')
        .where({ id: record.ownerId })
        .forNoKeyUpdate()
        .first('id')
      const held: Array<{ id: string }> = await trx('webhooks')
        .where({ owner_id: record.ownerId })
        .select('id')
      if (held.length >= most) return false
      await trx('webhooks').insert({
        id: record.id,
        owner_id: record.ownerId,
        url: record.url,
        events: JSON.stringify(record.events),
        sealed_secret: record.sealedSecret,
        created_at: record.createdAt,
        last_delivered_at: record.lastDeliveredAt,
        turned_off_at: record.turnedOffAt,
      })
      return true
    })
  }

  async listByOwner(ownerId: string): Promise<WebhookRecord[]> {
    const rows: WebhookRow[] = await this.#database('webhooks')
      .where({ owner_id: ownerId })
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
    return rows.map(toWebhook)
  }

  async find(ownerId: string, id: string): Promise<WebhookRecord | null> {
    const row: WebhookRow | undefined = await this.#database('webhooks')
      .where({ owner_id: ownerId, id })
      .first()
    return row === undefined ? null : toWebhook(row)
  }

  async delete(ownerId: string, id: string): Promise<WebhookRecord | null> {
    const deleted: WebhookRow[] = await this.#database('webhooks')
      .where({ owner_id: ownerId, id })
      .delete()
      .returning('*')
    const [row] = deleted
    return row === undefined ? null : toWebhook(row)
  }

  async turnOn(ownerId: string, id: string): Promise<WebhookRecord | null> {
    const changed: WebhookRow[] = await this.#database('webhooks')
      .where({ owner_id: ownerId, id })
      .update({ turned_off_at: null })
      .returning('*')
    const [row] = changed
    return row === undefined ? null : toWebhook(row)
  }

  async turnOff(id: string, now: string): Promise<boolean> {
    const changed = await this.#database('webhooks')
      .where({ id })
      .whereNull('turned_off_at')
      .update({ turned_off_at: now })
    return changed === 1
  }

  async addDelivery(delivery: NewDelivery): Promise<DeliveryRecord> {
    const row = newRow(delivery)
    await this.#database('webhook_deliveries').insert(row)
    return toDelivery(row)
  }

  async listDeliveries(
    webhookId: string,
    request: PageRequest,
  ): Promise<DeliveryRecord[]> {
    const rows = await pageRows<DeliveryRow>(
      this.#database('webhook_deliveries').where({ webhook_id: webhookId }),
      { key: 'created_at', id: 'id' },
      request,
    )
    return rows.map(toDelivery)
  }

  async claimDue(request: ClaimRequest): Promise<DueDelivery[]> {
    const { now, leaseUntil, limit, except } = request
    return this.#database.transaction(async (trx) => {
      const due: { rows: Array<{ id: string }> } = await trx.raw(DUE, {
        now,
        limit,
        except: [...except],
      })
      const ids = due.rows.map(({ id }) => id)
      if (ids.length === 0) return []
      await trx('webhook_deliveries')
        .whereIn('id', ids)
        .update({
          attempts: trx.raw('attempts + 1'),
          next_attempt_at: leaseUntil,
        })
      const rows: DueRow[] = await trx({ delivery: 'webhook_deliveries' })
        .join({ webhook: 'webhooks' }, 'webhook.id', 'delivery.webhook_id')
        .whereIn('delivery.id', ids)
        .select(
          'delivery.id',
          'delivery.webhook_id',
          'delivery.type',
          'delivery.body',
          'delivery.attempts',
          'delivery.created_at',
          'webhook.owner_id',
          'webhook.url',
          'webhook.sealed_secret',
          'webhook.last_delivered_at',
        )
      return rows.map(toDue)
    })
  }

  async markDelivered(id: string, now: string): Promise<void> {
    await this.#database.transaction(async (trx) => {
      const changed: Array<{ webhook_id: string }> = await trx(
        'webhook_deliveries',
      )
        .where({ id })
        .update({
          state: DeliveryState.Delivered,
          next_attempt_at: null,
          problem: null,
          finished_at: now,
        })
        .returning('webhook_id')
      const [delivery] = changed
      if (delivery === undefined) return
      await trx('webhooks')
        .where({ id: delivery.webhook_id })
        .update({ last_delivered_at: now })
    })
  }

  async markFailed(
    id: string,
    { problem, nextAttemptAt, now }: Parameters<WebhookDao['markFailed']>[1],
  ): Promise<void> {
    const isOver = nextAttemptAt === null
    await this.#database('webhook_deliveries')
      .where({ id })
      .update({
        problem,
        next_attempt_at: nextAttemptAt,
        state: isOver ? DeliveryState.Failed : DeliveryState.Waiting,
        finished_at: isOver ? now : null,
      })
  }

  async deleteDeliveriesBefore(cutoff: string): Promise<number> {
    return this.#database('webhook_deliveries')
      .where('created_at', '<', cutoff)
      .delete()
  }
}
