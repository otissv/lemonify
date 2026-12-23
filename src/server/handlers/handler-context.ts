import type { Actor } from '../domain/actor.ts'
import { fieldsOf } from '../services/checked-input.ts'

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

/** A request about one layer of a document. */
export type LayerContext = HandlerContext & {
  params: { id: string; layerId: string }
}

/** A request about one step of a document. */
export type StepContext = HandlerContext & {
  params: { id: string; stepId: string }
}

/** A body with the document and step its address names, as the services take them. */
export function onStep({ params, body }: StepContext): Record<string, unknown> {
  const { id, stepId } = params
  return { ...fieldsOf(body), documentId: id, stepId }
}

/** A body with the document and layer its address names. */
export function onLayer({
  params,
  body,
}: LayerContext): Record<string, unknown> {
  const { id, layerId } = params
  return { ...fieldsOf(body), documentId: id, layerId }
}
