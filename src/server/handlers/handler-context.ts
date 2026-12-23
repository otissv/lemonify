import type { Actor } from '../domain/actor.ts'

/** What a request brought, as the API layer passes it to a handler; the query, headers and body are not checked yet. */
export type HandlerContext = {
  actor: Actor
  query?: unknown
  headers?: Readonly<Record<string, unknown>>
  body?: unknown
  /** Ends when the person asking has gone. */
  signal?: AbortSignal | undefined
}

/** A request about one thing, which its address names. */
export type ItemContext = HandlerContext & { params: { id: string } }
