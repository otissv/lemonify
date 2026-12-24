import type {
  DeliveryType,
  DeliveryView,
  WebhookEvent,
  WebhookView,
} from '@/features/webhooks/webhook'

import type { PageRequest } from '../lists/page.ts'

export type WebhookRecord = WebhookView & {
  ownerId: string
  /** What its messages are signed with, as `SecretBox` keeps it. */
  sealedSecret: string
}

export type DeliveryRecord = DeliveryView & {
  webhookId: string
  /** The very text that is sent and signed. */
  body: string
}

export type NewDelivery = Pick<
  DeliveryRecord,
  'id' | 'webhookId' | 'type' | 'subjectId' | 'body' | 'createdAt'
>

/** Something that happened, for every webhook of its owner that asked to be told. */
export type WebhookNews = {
  ownerId: string
  type: WebhookEvent
  subjectId: string
  body: string
  at: string
}

/** A message to send now, with where to. */
export type DueDelivery = {
  id: string
  type: DeliveryType
  body: string
  /** How often it was sent, this time included. */
  attempts: number
  createdAt: string
  webhook: Pick<
    WebhookRecord,
    'id' | 'ownerId' | 'url' | 'sealedSecret' | 'lastDeliveredAt'
  >
}

export type ClaimRequest = {
  now: string
  /** When a message is due again if the server that took it says nothing more of it. */
  leaseUntil: string
  limit: number
  /** Webhooks a message is being sent to already. */
  except: ReadonlyArray<string>
}

/** Where people asked to be told, and the messages for them. */
export interface WebhookDao {
  /** Stores the webhook, unless its owner has `most` already; of several at once, no more than that are stored. Returns whether it was. */
  insert(record: WebhookRecord, most: number): Promise<boolean>
  /** The owner's webhooks, newest first. */
  listByOwner(ownerId: string): Promise<WebhookRecord[]>
  find(ownerId: string, id: string): Promise<WebhookRecord | null>
  /** Deletes the webhook and its messages. Returns the one that went, or null when the owner had no such webhook. */
  delete(ownerId: string, id: string): Promise<WebhookRecord | null>
  /** Returns the webhook as it is then, or null when the owner has no such webhook. */
  turnOn(ownerId: string, id: string): Promise<WebhookRecord | null>
  /** Sends it no more messages until it is turned on. Returns whether it was on. */
  turnOff(id: string, now: string): Promise<boolean>
  /** Keeps a message for one webhook, due at once. */
  addDelivery(delivery: NewDelivery): Promise<DeliveryRecord>
  /** One page of a webhook's messages, by when they were made. */
  listDeliveries(
    webhookId: string,
    request: PageRequest,
  ): Promise<DeliveryRecord[]>
  /** Takes messages that are due, the longest due of each webhook that is on, for one server alone; each counts as sent once more. */
  claimDue(request: ClaimRequest): Promise<DueDelivery[]>
  /** The webhook took the message. */
  markDelivered(id: string, now: string): Promise<void>
  /** It did not; it is sent again at `nextAttemptAt`, or never when that is null. */
  markFailed(
    id: string,
    failure: { problem: string; nextAttemptAt: string | null; now: string },
  ): Promise<void>
  /** Deletes messages made before `cutoff`. Returns how many went. */
  deleteDeliveriesBefore(cutoff: string): Promise<number>
}
