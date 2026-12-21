import { describe, expect, it } from 'vitest'

import { EngineStatus } from '@/features/render-engine/engine-kind'
import type { RenderEngineClient } from '@/features/render-engine/render-engine-client'
import { createRenderEngineSession } from '@/features/render-engine/render-engine-session'

class FakeClient implements RenderEngineClient {
  started = 0
  stopped = 0
  constructor(readonly report: (status: EngineStatus) => void) {}
  start(): void {
    this.started += 1
    this.report(EngineStatus.Starting)
  }
  stop(): void {
    this.stopped += 1
  }
  render(): never {
    throw new Error('not used')
  }
  readPixels(): never {
    throw new Error('not used')
  }
  show(): never {
    throw new Error('not used')
  }
  hide(): void {}
  frame(): never {
    throw new Error('not used')
  }
}

function setUp(): {
  clients: FakeClient[]
  session: ReturnType<typeof createRenderEngineSession>
} {
  const clients: FakeClient[] = []
  const session = createRenderEngineSession((report) => {
    const client = new FakeClient(report)
    clients.push(client)
    return client
  })
  return { clients, session }
}

describe('the render engine session: one engine per tab while an editor is open', () => {
  it('starts the engine when the first editor opens', () => {
    const { clients, session } = setUp()
    expect(session.status()).toBe(EngineStatus.Starting)
    session.acquire()
    expect(clients).toHaveLength(1)
    expect(clients[0]?.started).toBe(1)
    expect(session.client()).toBe(clients[0])
  })

  it('shares the engine between editors', () => {
    const { clients, session } = setUp()
    session.acquire()
    session.acquire()
    expect(clients).toHaveLength(1)
  })

  it('keeps the engine while any editor is open, and stops it after the last', () => {
    const { clients, session } = setUp()
    const first = session.acquire()
    const second = session.acquire()
    first()
    first()
    expect(clients[0]?.stopped).toBe(0)
    second()
    expect(clients[0]?.stopped).toBe(1)
    expect(session.client()).toBeUndefined()
    expect(session.status()).toBe(EngineStatus.Starting)
  })

  it('tells listeners what the engine picked, until they stop listening', () => {
    const { clients, session } = setUp()
    const heard: EngineStatus[] = []
    const unsubscribe = session.subscribe(() => {
      heard.push(session.status())
    })
    session.acquire()
    clients[0]?.report(EngineStatus.WebGl2)
    unsubscribe()
    clients[0]?.report(EngineStatus.Server)
    expect(heard).toEqual([EngineStatus.WebGl2])
    expect(session.status()).toBe(EngineStatus.Server)
  })

  it('ignores what a stopped engine reports', () => {
    const { clients, session } = setUp()
    const release = session.acquire()
    release()
    clients[0]?.report(EngineStatus.WebGpu)
    expect(session.status()).toBe(EngineStatus.Starting)
  })

  it('starts a new engine when an editor opens again', () => {
    const { clients, session } = setUp()
    session.acquire()()
    session.acquire()
    expect(clients).toHaveLength(2)
  })
})
