import type { Actor } from '../domain/actor.ts'

/** What a request brought, as the API layer passes it to a handler; the body is not checked yet. */
export type HandlerContext = {
  actor: Actor
  body?: unknown
}
