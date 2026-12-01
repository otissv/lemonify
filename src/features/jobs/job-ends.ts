const waiting = new Map<string, Set<() => void>>()

function wake(listeners: Set<() => void> | undefined): void {
  if (listeners === undefined) return
  for (const listener of listeners) listener()
}

/**
 * Resolves once the Job may have ended: the live-update channel said so, the
 * tab caught up after a time when it could not hear, or `signal` aborted. The
 * wait starts when this is called, so a caller starts it before reading the
 * Job and hears an announcement made while it reads.
 */
export function untilJobMayHaveEnded(
  id: string,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const listeners = waiting.get(id) ?? new Set<() => void>()
    waiting.set(id, listeners)
    function done(): void {
      listeners.delete(done)
      if (listeners.size === 0 && waiting.get(id) === listeners) {
        waiting.delete(id)
      }
      signal.removeEventListener('abort', done)
      resolve()
    }
    listeners.add(done)
    signal.addEventListener('abort', done, { once: true })
  })
}

/** The live-update channel said this Job ended. */
export function jobEnded(id: string): void {
  wake(waiting.get(id))
}

/** The tab could not hear for a while, so any Job it waits for may have ended. */
export function jobsMayHaveEnded(): void {
  for (const listeners of [...waiting.values()]) wake(listeners)
}
