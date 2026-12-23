import { describe, expect, it, vi } from 'vitest'

import { LutTileClient } from '@/features/luts/lut-tile-client'
import type { LutTileWorkerLike } from '@/features/luts/lut-tile-client'
import {
  LutTileReplyType,
  LutTileRequestType,
} from '@/features/luts/lut-tile-protocol'
import type {
  LutTileReply,
  LutTileRequest,
} from '@/features/luts/lut-tile-protocol'

class FakeWorker implements LutTileWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  readonly sent: LutTileRequest[] = []
  terminated = false

  postMessage(message: LutTileRequest): void {
    this.sent.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  reply(message: LutTileReply): void {
    this.onmessage?.(new MessageEvent('message', { data: message }))
  }
}

function started(): { client: LutTileClient; worker: FakeWorker } {
  const worker = new FakeWorker()
  return { client: new LutTileClient(() => worker), worker }
}

const never = new AbortController().signal

describe('LutTileClient', () => {
  it('asks the worker for a sample and resolves when it is read', async () => {
    const { client, worker } = started()
    const sampled = client.setSample('/sample')
    expect(worker.sent).toEqual([
      { type: LutTileRequestType.Sample, id: 0, url: '/sample' },
    ])
    worker.reply({ type: LutTileReplyType.Sampled, id: 0 })
    await expect(sampled).resolves.toBeUndefined()
  })

  it('rejects a sample the worker could not read, with its message', async () => {
    const { client, worker } = started()
    const sampled = client.setSample('/sample')
    worker.reply({
      type: LutTileReplyType.Failed,
      id: 0,
      message: 'The picture could not be read.',
    })
    await expect(sampled).rejects.toThrow('The picture could not be read.')
  })

  it('gives the pixels the worker drew for a LUT', async () => {
    const { client, worker } = started()
    const tile = client.tile('/api/v1/luts/a/file', never)
    expect(worker.sent).toEqual([
      { type: LutTileRequestType.Render, id: 0, path: '/api/v1/luts/a/file' },
    ])
    worker.reply({
      type: LutTileReplyType.Rendered,
      id: 0,
      pixels: Uint8ClampedArray.from([1, 2, 3, 4]).buffer,
    })
    expect([...(await tile)]).toEqual([1, 2, 3, 4])
  })

  it('matches each answer to its ask when they come back out of order', async () => {
    const { client, worker } = started()
    const first = client.tile('/api/v1/luts/a/file', never)
    const second = client.tile('/api/v1/luts/b/file', never)
    worker.reply({
      type: LutTileReplyType.Rendered,
      id: 1,
      pixels: Uint8ClampedArray.from([9]).buffer,
    })
    worker.reply({
      type: LutTileReplyType.Rendered,
      id: 0,
      pixels: Uint8ClampedArray.from([7]).buffer,
    })
    expect([...(await first)]).toEqual([7])
    expect([...(await second)]).toEqual([9])
  })

  it('rejects a render the worker failed', async () => {
    const { client, worker } = started()
    const tile = client.tile('/api/v1/luts/a/file', never)
    worker.reply({
      type: LutTileReplyType.Failed,
      id: 0,
      message: 'The LUT could not be read.',
    })
    await expect(tile).rejects.toThrow('The LUT could not be read.')
  })

  it('stops a render the caller no longer wants, and tells the worker', async () => {
    const { client, worker } = started()
    const controller = new AbortController()
    const tile = client.tile('/api/v1/luts/a/file', controller.signal)
    controller.abort()
    await expect(tile).rejects.toThrow()
    expect(worker.sent.at(-1)).toEqual({
      type: LutTileRequestType.Cancel,
      id: 0,
    })
  })

  it('ignores the answer to a render it stopped', async () => {
    const { client, worker } = started()
    const controller = new AbortController()
    const tile = client.tile('/api/v1/luts/a/file', controller.signal)
    controller.abort()
    await expect(tile).rejects.toThrow()
    expect(() =>
      worker.reply({
        type: LutTileReplyType.Rendered,
        id: 0,
        pixels: new ArrayBuffer(4),
      }),
    ).not.toThrow()
  })

  it('asks nothing for a render already stopped', async () => {
    const { client, worker } = started()
    const controller = new AbortController()
    controller.abort()
    await expect(
      client.tile('/api/v1/luts/a/file', controller.signal),
    ).rejects.toThrow()
    expect(worker.sent).toEqual([])
  })

  it('fails what is waiting when the worker breaks', async () => {
    const { client, worker } = started()
    const tile = client.tile('/api/v1/luts/a/file', never)
    worker.onerror?.(new ErrorEvent('error', { message: 'boom' }))
    await expect(tile).rejects.toThrow('The LUT pictures could not be drawn.')
  })

  it('frees the worker and fails what is waiting when it is destroyed', async () => {
    const { client, worker } = started()
    const tile = client.tile('/api/v1/luts/a/file', never)
    client.destroy()
    expect(worker.terminated).toBe(true)
    await expect(tile).rejects.toThrow()
  })

  it('refuses new asks once destroyed', async () => {
    const { client } = started()
    client.destroy()
    await expect(client.tile('/api/v1/luts/a/file', never)).rejects.toThrow()
    await expect(client.setSample('/sample')).rejects.toThrow()
  })

  it('says so where the browser has no workers', async () => {
    const client = new LutTileClient(() => undefined)
    await expect(client.setSample('/sample')).rejects.toThrow(
      'This browser cannot draw the LUT pictures.',
    )
    await expect(client.tile('/api/v1/luts/a/file', never)).rejects.toThrow(
      'This browser cannot draw the LUT pictures.',
    )
  })

  it('does not start the worker until it is asked for something', () => {
    const create = vi.fn(() => new FakeWorker())
    new LutTileClient(create)
    expect(create).not.toHaveBeenCalled()
  })
})
