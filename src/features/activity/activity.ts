import { z } from 'zod'

import { KeyAccess } from '@/features/api-keys/api-key'
import { pageQuerySchema } from '@/features/lists/list-query'

/** What was done that its person may want to look back at. */
export enum ActivityAction {
  SignedIn = 'signed-in',
  ApiKeyMade = 'api-key-made',
  ApiKeyCancelled = 'api-key-cancelled',
  AgentApproved = 'agent-approved',
  AgentRemoved = 'agent-removed',
  Deleted = 'deleted',
  WebhookMade = 'webhook-made',
  WebhookRemoved = 'webhook-removed',
}

/** What it was done through. */
export enum Through {
  Website = 'website',
  ApiKey = 'api-key',
  Agent = 'agent',
  CommandLine = 'command-line',
}

/** What can be deleted several at a time. */
export const DELETED_KINDS = [
  'document',
  'workflow',
  'run',
  'image',
  'lut',
  'result',
] as const

export type DeletedKind = (typeof DELETED_KINDS)[number]

/** The most ids kept of one deletion; all of them are counted. */
export const MOST_IDS_KEPT = 100

const named = z.object({ id: z.string(), name: z.string() })
const allowed = named.extend({ access: z.enum(KeyAccess) })

export const activityEventSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal(ActivityAction.SignedIn) }),
  allowed.extend({ action: z.literal(ActivityAction.ApiKeyMade) }),
  allowed.extend({ action: z.literal(ActivityAction.ApiKeyCancelled) }),
  allowed.extend({ action: z.literal(ActivityAction.AgentApproved) }),
  allowed.extend({ action: z.literal(ActivityAction.AgentRemoved) }),
  z.object({
    action: z.literal(ActivityAction.Deleted),
    kind: z.enum(DELETED_KINDS),
    count: z.number().int().positive(),
    /** The first of them. */
    ids: z.array(z.string()).max(MOST_IDS_KEPT),
  }),
  named.extend({ action: z.literal(ActivityAction.WebhookMade) }),
  named.extend({ action: z.literal(ActivityAction.WebhookRemoved) }),
])

export type ActivityEvent = z.infer<typeof activityEventSchema>

/** One thing that was done with a person's account. */
export const activitySchema = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  event: activityEventSchema,
  through: z.enum(Through),
  /** The API key or agent it was done through, as it was called then; null for the website and the command line. */
  by: named.nullable(),
  /** The request it was part of; null on the command line. */
  requestId: z.string().nullable(),
})

export type ActivityView = z.infer<typeof activitySchema>

export const ACTIVITY_SORTS = ['newest', 'oldest'] as const

/** What the list of activity takes. */
export const activityListQuerySchema = pageQuerySchema(ACTIVITY_SORTS)
