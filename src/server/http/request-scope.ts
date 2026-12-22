import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'

const KEY = Symbol.for('lemonify.request-scope')

type Holder = { [KEY]?: AsyncLocalStorage<string> }

/** Kept on `globalThis`, so a module the dev server loads again still sees the id the first copy set. */
function scope(): AsyncLocalStorage<string> {
  const holder = globalThis as Holder
  holder[KEY] ??= new AsyncLocalStorage<string>()
  return holder[KEY]
}

/** The id of the request being answered, or of the one that queued the Job being run; undefined outside both. */
export function currentRequestId(): string | undefined {
  return scope().getStore()
}

/** Runs `work` as part of the request with this id: every log line and queued Job of it carries the id. */
export function withRequestId<T>(id: string, work: () => T): T {
  return scope().run(id, work)
}

/** Runs `work` as part of the current request, or of a new one. The id is always the server's own; one a caller sends is not trusted. */
export function inRequest<T>(work: (requestId: string) => T): T {
  const current = currentRequestId()
  if (current !== undefined) return work(current)
  const id = randomUUID()
  return withRequestId(id, () => work(id))
}
