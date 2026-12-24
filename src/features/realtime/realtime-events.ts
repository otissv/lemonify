import { z } from 'zod'

/** Bumped when a message changes shape, so an old tab and a new server can tell. */
export const REALTIME_PROTOCOL_VERSION = 1

/** Where the realtime server listens, on its own port. */
export const REALTIME_PATH = '/realtime'

/** Names the browser tab a request is from. */
export const TAB_HEADER = 'X-Tab-Id'

export const tabIdSchema = z.uuid()

const id = z.string().min(1).max(200)

/**
 * What the server tells a person's open tabs. An event says only that
 * something changed and which thing: never its content. A tab reads the
 * content through the same checked requests as any other read, so an event on
 * its own gives away nothing.
 */
export const RealtimeEventSchema = z.discriminatedUnion('type', [
  /** A document was made, removed, renamed, moved in the list or had its image changed: the list is out of date. `tab` is the tab that asked for it, which has the change already. */
  z.strictObject({
    type: z.literal('documents.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** A document's content or name is now at this revision; `tab` as above. */
  z.strictObject({
    tab: tabIdSchema.optional(),
    type: z.literal('document.updated'),
    documentId: id,
    revision: z.number().int().nonnegative(),
    updatedAt: z.iso.datetime(),
  }),
  z.strictObject({ type: z.literal('document.deleted'), documentId: id }),
  /** An AI result or an export was made or removed. */
  z.strictObject({ type: z.literal('results.changed') }),
  /** An image was uploaded to the library or deleted from it: the library is out of date; `tab` as above. */
  z.strictObject({
    type: z.literal('sources.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** A LUT was added to the library or deleted from it: the LUTs are out of date; `tab` as above. */
  z.strictObject({
    type: z.literal('luts.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** Library pictures were worked out for search by meaning: how many still wait, and what a search finds, is out of date (AI tools decision 80). */
  z.strictObject({ type: z.literal('search.changed') }),
  /** Library pictures' captions were written or edited: what a picture's caption says, and what a search finds, is out of date (AI tools decisions 88 to 90). */
  z.strictObject({
    type: z.literal('captions.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** Text was read in library pictures, or the person chose another script: what a picture's text says, and what a search finds, is out of date (AI tools decisions 93, 95 and 96). */
  z.strictObject({ type: z.literal('texts.changed') }),
  /** A workflow's content or name is now at this revision; `tab` as above. */
  z.strictObject({
    tab: tabIdSchema.optional(),
    type: z.literal('workflow.updated'),
    workflowId: id,
    revision: z.number().int().nonnegative(),
    updatedAt: z.iso.datetime(),
  }),
  z.strictObject({ type: z.literal('workflow.deleted'), workflowId: id }),
  /** The person's recipe of a LUT is now at this revision (LUT lab decision 2); `tab` as above. */
  z.strictObject({
    tab: tabIdSchema.optional(),
    type: z.literal('recipe.updated'),
    lutId: id,
    revision: z.number().int().nonnegative(),
    updatedAt: z.iso.datetime(),
  }),
  /** A workflow was made, removed or renamed: the list is out of date; `tab` as above. */
  z.strictObject({
    type: z.literal('workflows.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** A workflow run started, got further, ended or was deleted; `tab` as above. */
  z.strictObject({
    type: z.literal('run.changed'),
    tab: tabIdSchema.optional(),
    runId: id,
  }),
  /** A document or workflow that this one's layers use, at any depth, changed: its picture is out of date. */
  z.strictObject({ type: z.literal('picture.changed'), itemId: id }),
  /** One of the person's Jobs ended: done, failed or cancelled. What it made is read through the usual checked request. */
  z.strictObject({ type: z.literal('job.finished'), jobId: id }),
  /** The person's key bindings were saved or reset; `tab` as above. */
  z.strictObject({
    type: z.literal('keybindings.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** The person made or cancelled an API key: the list is out of date; `tab` as above. */
  z.strictObject({
    type: z.literal('api-keys.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** The person approved an agent, changed what one may do or removed one: the list is out of date; `tab` as above. */
  z.strictObject({
    type: z.literal('agents.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** The person made, removed or turned on a webhook, or a message was sent to one: the list and its messages are out of date; `tab` as above. */
  z.strictObject({
    type: z.literal('webhooks.changed'),
    tab: tabIdSchema.optional(),
  }),
  /** Something was done with the person's account that they may want to look back at: the list of activity is out of date. No reply says so, so the tab that did it hears it too. */
  z.strictObject({ type: z.literal('activity.changed') }),
  /** Sent now and then, so a tab can tell a quiet connection from a dead one. */
  z.strictObject({ type: z.literal('heartbeat') }),
])

export type RealtimeEvent = z.infer<typeof RealtimeEventSchema>

export const RealtimeMessageSchema = z.strictObject({
  v: z.literal(REALTIME_PROTOCOL_VERSION),
  event: RealtimeEventSchema,
})

export type RealtimeMessage = z.infer<typeof RealtimeMessageSchema>

export function encodeEvent(event: RealtimeEvent): string {
  return JSON.stringify({
    v: REALTIME_PROTOCOL_VERSION,
    event,
  } satisfies RealtimeMessage)
}

/** The event in a message from the server, or undefined when it is not one this tab understands. */
export function decodeEvent(text: string): RealtimeEvent | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  const parsed = RealtimeMessageSchema.safeParse(value)
  return parsed.success ? parsed.data.event : undefined
}

/**
 * Why a connection was closed, where the browser can read it. The 4000s are
 * this app's own.
 */
export const CloseCode = {
  /** The server is shutting down; reconnect. */
  GoingAway: 1001,
  /** The client sent something this channel does not take. */
  PolicyViolation: 1008,
  /** The client cannot keep up. */
  TryAgainLater: 1013,
  /** The sign-in ended; do not reconnect until signed in again. */
  SignedOut: 4401,
} as const
