import { EngineStatus } from '@/features/render-engine/engine-kind'
import type { RenderEngineClient } from '@/features/render-engine/render-engine-client'

export type MakeRenderEngineClient = (
  report: (status: EngineStatus) => void,
) => RenderEngineClient

export interface RenderEngineSession {
  /** Starts the engine if no editor has it yet. Returns the way to let it go; the engine stops when the last editor lets go. */
  acquire(): () => void
  status(): EngineStatus
  subscribe(listener: () => void): () => void
  /** The running engine's client, while an editor has it. */
  client(): RenderEngineClient | undefined
}

/**
 * One browser engine per tab, shared by the editors open in it, started when
 * the first opens and stopped when the last closes, so its GPU memory is
 * freed when no editor needs it.
 */
export function createRenderEngineSession(
  makeClient: MakeRenderEngineClient,
): RenderEngineSession {
  let client: RenderEngineClient | undefined
  let users = 0
  let status: EngineStatus = EngineStatus.Starting
  const listeners = new Set<() => void>()

  function setStatus(next: EngineStatus): void {
    if (status === next) return
    status = next
    for (const listener of [...listeners]) listener()
  }

  function release(): void {
    users -= 1
    if (users > 0) return
    const stopping = client
    client = undefined
    stopping?.stop()
    setStatus(EngineStatus.Starting)
  }

  return {
    acquire() {
      users += 1
      if (client === undefined) {
        const started = makeClient((next) => {
          if (client === started) setStatus(next)
        })
        client = started
        started.start()
      }
      let released = false
      return () => {
        if (released) return
        released = true
        release()
      }
    },
    status: () => status,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    client: () => client,
  }
}
