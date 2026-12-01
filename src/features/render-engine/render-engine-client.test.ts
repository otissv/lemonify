import { describe, expect, it } from 'vitest'

import { EngineStatus } from '@/features/render-engine/engine-kind'
import { createRenderEngineClient } from '@/features/render-engine/render-engine-client'
import type { WorkerLike } from '@/features/render-engine/render-engine-client'
import {
  EngineUnavailableError,
  RenderEngineError,
  RenderPlanError,
} from '@/features/render-engine/render-engine-errors'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { RenderProgram } from '@/features/render-engine/programs'
import {
  WorkerReplyType,
  WorkerRequestType,
} from '@/features/render-engine/render-worker-protocol'
import type {
  WorkerReply,
  WorkerRequest,
} from '@/features/render-engine/render-worker-protocol'

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  readonly posted: Array<{ message: WorkerRequest; transfer: Transferable[] }> =
    []
  terminated = false

  postMessage(message: WorkerRequest, transfer: Transferable[]): void {
    this.posted.push({ message, transfer })
  }

  terminate(): void {
    this.terminated = true
  }

  reply(data: WorkerReply | Record<string, unknown>): void {
    this.onmessage?.(new MessageEvent('message', { data }))
  }

  get last(): WorkerRequest {
    const last = this.posted.at(-1)
    if (last === undefined) throw new Error('Nothing posted.')
    return last.message
  }
}

const REQUEST: RenderRequest = {
  nodes: [
    {
      kind: RenderNodeKind.Pass,
      key: 'fill',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 1],
      width: 1,
      height: 1,
    },
  ],
  target: 'fill',
}

function setUp(worker: FakeWorker | undefined): {
  worker: FakeWorker | undefined
  statuses: EngineStatus[]
  client: ReturnType<typeof createRenderEngineClient>
} {
  const statuses: EngineStatus[] = []
  const client = createRenderEngineClient({
    createWorker: () => worker,
    onStatus: (status) => {
      statuses.push(status)
    },
  })
  return { worker, statuses, client }
}

function started(): {
  worker: FakeWorker
  statuses: EngineStatus[]
  client: ReturnType<typeof createRenderEngineClient>
} {
  const worker = new FakeWorker()
  const set = setUp(worker)
  set.client.start()
  return { ...set, worker }
}

function requestId(message: WorkerRequest): number {
  if (!('id' in message)) throw new Error(`${message.type} has no id.`)
  return message.id
}

describe('the render engine client', () => {
  it('uses the server previews when the browser has no workers', async () => {
    const { client, statuses } = setUp(undefined)
    client.start()
    expect(statuses).toEqual([EngineStatus.Server])
    await expect(client.render(REQUEST)).rejects.toThrow(EngineUnavailableError)
  })

  it('starts the engine in the worker and passes on what it picked', () => {
    const { worker, statuses } = started()
    expect(worker.last).toEqual({ type: WorkerRequestType.Start })
    worker.reply({ type: WorkerReplyType.Status, status: EngineStatus.WebGpu })
    expect(statuses).toEqual([EngineStatus.Starting, EngineStatus.WebGpu])
  })

  it('starts one worker however often it is started', () => {
    const { worker, client } = started()
    client.start()
    expect(worker.posted).toHaveLength(1)
  })

  it('sends a render and answers with the size the worker rendered', async () => {
    const { worker, client } = started()
    const rendered = client.render(REQUEST)
    const message = worker.last
    expect(message).toMatchObject({
      type: WorkerRequestType.Render,
      request: REQUEST,
    })
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: requestId(message),
      size: { width: 1, height: 1 },
    })
    await expect(rendered).resolves.toEqual({ width: 1, height: 1 })
  })

  it('reads a picture back', async () => {
    const { worker, client } = started()
    const read = client.readPixels('fill')
    const message = worker.last
    expect(message).toMatchObject({
      type: WorkerRequestType.ReadPixels,
      key: 'fill',
    })
    const data = new Uint8Array([1, 2, 3, 4])
    worker.reply({
      type: WorkerReplyType.Pixels,
      id: requestId(message),
      pixels: { width: 1, height: 1, data },
    })
    await expect(read).resolves.toEqual({ width: 1, height: 1, data })
  })

  it('passes on what failed in the worker as the same kind of error', async () => {
    const { worker, client } = started()
    const read = client.readPixels('missing')
    worker.reply({
      type: WorkerReplyType.Failed,
      id: requestId(worker.last),
      error: { name: 'RenderPlanError', message: 'No picture.' },
    })
    await expect(read).rejects.toThrow(new RenderPlanError('No picture.'))
  })

  it('turns an error it does not know into a render engine error', async () => {
    const { worker, client } = started()
    const read = client.readPixels('fill')
    worker.reply({
      type: WorkerReplyType.Failed,
      id: requestId(worker.last),
      error: { name: 'TypeError', message: 'x is undefined' },
    })
    const error = await read.catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(RenderEngineError)
    expect(error).toHaveProperty('message', 'x is undefined')
  })

  it('ignores a message that is not a reply, or answers nothing it asked', async () => {
    const { worker, client, statuses } = started()
    const read = client.readPixels('fill')
    worker.reply({ type: 'gossip' })
    worker.reply({ type: WorkerReplyType.Status, status: 'warp-drive' })
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: 9999,
      size: { width: 1, height: 1 },
    })
    expect(statuses).toEqual([EngineStatus.Starting])
    worker.reply({
      type: WorkerReplyType.Failed,
      id: requestId(worker.last),
      error: { name: 'RenderPlanError', message: 'done' },
    })
    await expect(read).rejects.toThrow('done')
  })

  it('falls back to the server previews when the worker breaks, failing what was waiting', async () => {
    const { worker, client, statuses } = started()
    const rendered = client.render(REQUEST)
    worker.onerror?.(new ErrorEvent('error'))
    expect(statuses.at(-1)).toBe(EngineStatus.Server)
    expect(worker.terminated).toBe(true)
    await expect(rendered).rejects.toThrow(EngineUnavailableError)
    await expect(client.render(REQUEST)).rejects.toThrow(EngineUnavailableError)
  })

  it('stops the worker and fails what was waiting when stopped', async () => {
    const { worker, client } = started()
    const read = client.readPixels('fill')
    client.stop()
    expect(worker.last).toEqual({ type: WorkerRequestType.Stop })
    expect(worker.terminated).toBe(true)
    await expect(read).rejects.toThrow(EngineUnavailableError)
  })
})
