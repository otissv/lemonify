import { z } from 'zod'

import { RunState } from '@/features/workflows/workflow-run'
import { pageQuerySchema } from '@/features/lists/list-query'
import { JobKind, JobState } from '@/server/jobs/job-types'

/** What an app can ask to be told. */
export enum WebhookEvent {
  JobFinished = 'job.finished',
  RunFinished = 'run.finished',
}

/** What is only sent when its person asks for it, to try the webhook. */
export const TEST_EVENT = 'webhook.test'

/**
 * The jobs a webhook tells about: what a person or app asked for and keeps.
 * Pictures shown on the page and indexing are the app's own work, and the
 * images of a run are told together when the run ends.
 */
export const TOLD_JOB_KINDS = [
  JobKind.Export,
  JobKind.AiStep,
  JobKind.AiMask,
  JobKind.AiLayer,
  JobKind.PortraitDepth,
] as const satisfies ReadonlyArray<JobKind>

export const MAX_WEBHOOK_URL_LENGTH = 2000
const WRONG_URL = 'Give a whole address that starts with https://.'

function isPlainHttps(address: string): boolean {
  if (!URL.canParse(address)) return false
  const { protocol, username, password, hash } = new URL(address)
  return (
    protocol === 'https:' && username === '' && password === '' && hash === ''
  )
}

export const newWebhookSchema = z.object({
  url: z
    .string(WRONG_URL)
    .trim()
    .max(
      MAX_WEBHOOK_URL_LENGTH,
      `An address has at most ${MAX_WEBHOOK_URL_LENGTH} characters.`,
    )
    .refine(isPlainHttps, {
      error: `${WRONG_URL} It has no name, password or # in it.`,
    })
    .transform((address) => new URL(address).href),
  events: z
    .array(
      z.enum(WebhookEvent, 'Choose from job.finished and run.finished.'),
      'Choose what to be told about.',
    )
    .min(1, 'Choose at least one thing to be told about.')
    .transform((events) => [...new Set(events)]),
})

export type NewWebhook = z.input<typeof newWebhookSchema>

export const webhookSchema = z.object({
  id: z.string(),
  url: z.string(),
  events: z.array(z.enum(WebhookEvent)),
  createdAt: z.iso.datetime(),
  /** When it last took a message; null when it never did. */
  lastDeliveredAt: z.iso.datetime().nullable(),
  /** When it was turned off, because it took no message for days or said it is gone; null while it is on. */
  turnedOffAt: z.iso.datetime().nullable(),
})

export type WebhookView = z.infer<typeof webhookSchema>

/** A webhook that was just made. What its messages are signed with is given this once. */
export const madeWebhookSchema = webhookSchema.extend({ secret: z.string() })

export type MadeWebhook = z.infer<typeof madeWebhookSchema>

export enum DeliveryState {
  /** Not sent yet, or to be sent again. */
  Waiting = 'waiting',
  Delivered = 'delivered',
  /** Given up. */
  Failed = 'failed',
}

export const deliverySchema = z.object({
  /** The message's own id, the same each time it is sent. */
  id: z.string(),
  type: z.enum([...Object.values(WebhookEvent), TEST_EVENT]),
  /** The job or run it is about; null for a test. */
  subjectId: z.string().nullable(),
  state: z.enum(DeliveryState),
  /** How often it was sent. */
  attempts: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  /** When it is sent next; null once it was taken or given up. */
  nextAttemptAt: z.iso.datetime().nullable(),
  /** Why the last try failed; null when it did not. */
  problem: z.string().nullable(),
  /** When it was taken or given up. */
  finishedAt: z.iso.datetime().nullable(),
})

export type DeliveryView = z.infer<typeof deliverySchema>
export type DeliveryType = DeliveryView['type']

export const DELIVERY_SORTS = ['newest', 'oldest'] as const

export const deliveryListQuerySchema = pageQuerySchema(DELIVERY_SORTS)

const finishedJobSchema = z.object({
  type: z.literal(WebhookEvent.JobFinished),
  timestamp: z.iso.datetime(),
  data: z.object({
    id: z.string(),
    kind: z.enum(TOLD_JOB_KINDS),
    state: z.enum([JobState.Done, JobState.Failed, JobState.Cancelled]),
    /** Why it failed; null when it did not. */
    error: z.string().nullable(),
    documentId: z.string().nullable(),
    /** The file it made, for an export or an AI step. */
    resultId: z.string().nullable(),
  }),
})

const finishedRunSchema = z.object({
  type: z.literal(WebhookEvent.RunFinished),
  timestamp: z.iso.datetime(),
  data: z.object({
    id: z.string(),
    number: z.number().int(),
    /** Null when the workflow was deleted. */
    workflowId: z.string().nullable(),
    state: z.enum([RunState.Done, RunState.Failed, RunState.Cancelled]),
  }),
})

const testSchema = z.object({
  type: z.literal(TEST_EVENT),
  timestamp: z.iso.datetime(),
  data: z.object({ webhookId: z.string() }),
})

/** The JSON a webhook is sent. */
export const webhookMessageSchema = z.discriminatedUnion('type', [
  finishedJobSchema,
  finishedRunSchema,
  testSchema,
])

export type WebhookMessage = z.infer<typeof webhookMessageSchema>
export type FinishedJobMessage = z.infer<typeof finishedJobSchema>
export type FinishedRunMessage = z.infer<typeof finishedRunSchema>
