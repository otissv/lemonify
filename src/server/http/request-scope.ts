import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'

import { Through } from '@/features/activity/activity'

import type { Caller } from '../domain/caller.ts'

const KEY = Symbol.for('lemonify.request-scope')

type RequestScope = {
  id: string
  /** What it was sent through, once that is known. */
  caller?: Caller
  /** The browser tab that asked, when one did. */
  tab?: string
}

type Holder = { [KEY]?: AsyncLocalStorage<RequestScope> }

/** Kept on `globalThis`, so a module the dev server loads again still sees the id the first copy set. */
function scope(): AsyncLocalStorage<RequestScope> {
  const holder = globalThis as Holder
  holder[KEY] ??= new AsyncLocalStorage<RequestScope>()
  return holder[KEY]
}

/** The id of the request being answered, or of the one that queued the Job being run; undefined outside both. */
export function currentRequestId(): string | undefined {
  return scope().getStore()?.id
}

/** The browser tab whose request is being answered; undefined for any other caller, and in a Job. */
export function currentTab(): string | undefined {
  return scope().getStore()?.tab
}

/** What the work is done through: the key or agent that sent the request, the website for any other, and the command line outside a request. */
export function currentCaller(): Caller {
  const store = scope().getStore()
  if (store === undefined) return { through: Through.CommandLine, by: null }
  return store.caller ?? { through: Through.Website, by: null }
}

/** Runs `work` as asked for through a key or agent, as part of the current request. */
export function withCaller<T>(caller: Caller, work: () => T): T {
  const current = scope().getStore()
  if (current === undefined) return work()
  return scope().run({ ...current, caller }, work)
}

/** Runs `work` as part of the request with this id: every log line and queued Job of it carries the id. */
export function withRequestId<T>(id: string, work: () => T): T {
  return scope().run({ id }, work)
}

/** Runs `work` as asked for by a browser tab, as part of the current request. */
export function withTab<T>(tab: string, work: () => T): T {
  const current = scope().getStore()
  if (current === undefined) return work()
  return scope().run({ ...current, tab }, work)
}

/** Runs `work` as part of the current request, or of a new one. The id is always the server's own; one a caller sends is not trusted. */
export function inRequest<T>(work: (requestId: string) => T): T {
  const current = currentRequestId()
  if (current !== undefined) return work(current)
  const id = randomUUID()
  return withRequestId(id, () => work(id))
}
