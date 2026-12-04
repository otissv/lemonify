import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { EngineStatus } from '@/features/render-engine/engine-kind'
import { createRenderEngineClient } from '@/features/render-engine/render-engine-client'
import type { WorkerLike } from '@/features/render-engine/render-engine-client'
import {
  EngineUnavailableError,
  UnsentNodesError,
  RenderEngineError,
  RenderPlanError,
} from '@/features/render-engine/render-engine-errors'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { RenderProgram } from '@/features/render-engine/programs'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
import type { PixelSource } from '@/features/render-engine/renderer'
import {
  FakeFrame,
  solidPixels,
} from '@/features/render-engine/testing/fake-renderer'
import {
  WorkerReplyType,
  WorkerRequestType,
} from '@/features/render-engine/render-worker-protocol'
import type {
  WorkerReply,
  WorkerRequest,
} from '@/features/render-engine/render-worker-protocol'

beforeAll(() => {
  vi.stubGlobal('ImageBitmap', FakeFrame)
})

afterAll(() => {
  vi.unstubAllGlobals()
})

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

/** What the worker says its part of a render took. */
const TIMING = { checkMs: 1, drawMs: 2, presentMs: 3 }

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
  targets: ['fill'],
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

  it('sends a render and answers with a frame of each target, by its key', async () => {
    const { worker, client } = started()
    const rendered = client.render(REQUEST)
    const message = worker.last
    expect(message).toMatchObject({
      type: WorkerRequestType.Render,
      request: REQUEST,
    })
    const frame = new FakeFrame(1, 1)
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: requestId(message),
      frames: [{ key: 'fill', frame }],
      timing: TIMING,
    })
    await expect(rendered).resolves.toEqual(new Map([['fill', frame]]))
  })

  it('says how long a render took in all and what the worker says its part took, when asked', async () => {
    const { worker, client } = started()
    const timed = vi.fn()
    const rendered = client.render(REQUEST, undefined, timed)
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: requestId(worker.last),
      frames: [],
      timing: TIMING,
    })
    await rendered
    expect(timed).toHaveBeenCalledTimes(1)
    expect(timed).toHaveBeenCalledWith({
      ...TIMING,
      totalMs: expect.any(Number),
    })
  })

  it('takes no answer that does not say how long the render took', async () => {
    const { worker, client } = started()
    const settled = vi.fn()
    void client.render(REQUEST).then(settled, settled)
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: requestId(worker.last),
      frames: [],
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).not.toHaveBeenCalled()
  })

  it('sends the images the worker asks for with the request again, moving their pixels', async () => {
    const { worker, client } = started()
    const request: RenderRequest = {
      nodes: [
        { kind: RenderNodeKind.Image, key: 'image' },
        { kind: RenderNodeKind.Image, key: 'kept' },
      ],
      targets: ['image'],
    }
    const pixels = solidPixels({ width: 1, height: 1 }, [1, 2, 3, 4])
    const asked: string[][] = []
    const rendered = client.render(request, async (keys) => {
      asked.push([...keys])
      return new Map<string, PixelSource>([
        ['image', { kind: PixelSourceKind.Pixels, pixels }],
      ])
    })
    worker.reply({
      type: WorkerReplyType.Missing,
      id: requestId(worker.last),
      keys: ['image'],
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(asked).toEqual([['image']])
    const resent = worker.posted.at(-1)
    expect(resent?.message).toMatchObject({
      type: WorkerRequestType.Render,
      request: {
        nodes: [
          {
            kind: RenderNodeKind.Image,
            key: 'image',
            source: { kind: PixelSourceKind.Pixels, pixels },
          },
          { kind: RenderNodeKind.Image, key: 'kept' },
        ],
        targets: ['image'],
      },
    })
    expect(resent?.transfer).toEqual([pixels.data.buffer])
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: requestId(worker.last),
      frames: [],
      timing: TIMING,
    })
    await expect(rendered).resolves.toEqual(new Map())
  })

  it('copies the pixels a request carries rather than moving them, and sends them again with the images the worker asks for', async () => {
    const { worker, client } = started()
    const carried = solidPixels({ width: 1, height: 1 }, [9, 8, 7, 6])
    const tile = solidPixels({ width: 1, height: 1 }, [1, 2, 3, 4])
    const mask = {
      kind: RenderNodeKind.Image,
      key: 'mask',
      source: { kind: PixelSourceKind.Pixels, pixels: carried },
    } as const
    const request: RenderRequest = {
      nodes: [{ kind: RenderNodeKind.Image, key: 'tile' }, mask],
      targets: ['tile', 'mask'],
    }
    const rendered = client.render(
      request,
      async () =>
        new Map<string, PixelSource>([
          ['tile', { kind: PixelSourceKind.Pixels, pixels: tile }],
        ]),
    )
    expect(worker.posted.at(-1)?.transfer).toEqual([])
    worker.reply({
      type: WorkerReplyType.Missing,
      id: requestId(worker.last),
      keys: ['tile'],
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    const resent = worker.posted.at(-1)
    expect(resent?.message).toMatchObject({
      request: {
        nodes: [
          {
            kind: RenderNodeKind.Image,
            key: 'tile',
            source: { kind: PixelSourceKind.Pixels, pixels: tile },
          },
          mask,
        ],
      },
    })
    expect(resent?.transfer).toEqual([tile.data.buffer])
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: requestId(worker.last),
      frames: [],
      timing: TIMING,
    })
    await expect(rendered).resolves.toEqual(new Map())
  })

  describe('strokes', () => {
    const PAINTED: RenderRequest = {
      nodes: [
        { kind: RenderNodeKind.Image, key: 'image' },
        {
          kind: RenderNodeKind.Strokes,
          key: 'painted',
          input: 'image',
          width: 1,
          height: 1,
          draws: [
            {
              kind: StrokeDrawKind.Lay,
              erase: false,
              colour: [1, 0, 0],
              hardness: 1,
              flow: 1,
              opacity: 1,
              clip: [0, 0, 1, 0, 1, 1, 0, 1],
              dabs: new Float32Array([0, 0, 1, 1]),
            },
          ],
        },
      ],
      targets: ['painted'],
    }

    function sentStrokes(worker: FakeWorker): unknown {
      const { message } = worker.posted.at(-1) ?? {}
      if (message?.type !== WorkerRequestType.Render) {
        throw new Error('No render sent.')
      }
      const node = message.request.nodes.find((each) => each.key === 'painted')
      return node?.kind === RenderNodeKind.Strokes ? node.draws : undefined
    }

    async function drawn(
      worker: FakeWorker,
      rendered: Promise<unknown>,
    ): Promise<void> {
      worker.reply({
        type: WorkerReplyType.Rendered,
        id: requestId(worker.last),
        frames: [],
        timing: TIMING,
      })
      await rendered
    }

    it('sends the strokes of a node with the first render that needs them, copied rather than moved, and leaves them out once the worker drew them', async () => {
      const { worker, client } = started()
      const first = client.render(PAINTED)
      expect(sentStrokes(worker)).toHaveLength(1)
      expect(worker.posted.at(-1)?.transfer).toEqual([])
      await drawn(worker, first)

      const second = client.render(PAINTED)
      expect(sentStrokes(worker)).toBeUndefined()
      await drawn(worker, second)
    })

    it('sends the strokes again when the worker asks for them, without asking for them as images', async () => {
      const { worker, client } = started()
      await drawn(worker, client.render(PAINTED))
      const supply = vi.fn(async () => new Map<string, PixelSource>())
      const rendered = client.render(PAINTED, supply)
      worker.reply({
        type: WorkerReplyType.Missing,
        id: requestId(worker.last),
        keys: ['painted'],
      })
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(supply).not.toHaveBeenCalled()
      expect(sentStrokes(worker)).toHaveLength(1)
      await drawn(worker, rendered)
    })

    it('sends the stroke of a laid node until the worker drew it, then leaves it out', async () => {
      const { worker, client } = started()
      const [image, strokes] = PAINTED.nodes
      const draw =
        strokes?.kind === RenderNodeKind.Strokes
          ? strokes.draws?.[0]
          : undefined
      if (image === undefined || draw?.kind !== StrokeDrawKind.Lay) {
        throw new Error('No stroke to lay.')
      }
      const laid: RenderRequest = {
        nodes: [
          image,
          {
            kind: RenderNodeKind.Laid,
            key: 'painted',
            input: 'image',
            width: 1,
            height: 1,
            series: 'stroke',
            draw,
          },
        ],
        targets: ['painted'],
      }
      const sentDraw = (): unknown => {
        const { message } = worker.posted.at(-1) ?? {}
        if (message?.type !== WorkerRequestType.Render) {
          throw new Error('No render sent.')
        }
        const node = message.request.nodes.find(
          (each) => each.key === 'painted',
        )
        return node?.kind === RenderNodeKind.Laid ? node.draw : undefined
      }
      const first = client.render(laid)
      expect(sentDraw()).toEqual(draw)
      await drawn(worker, first)
      const second = client.render(laid)
      expect(sentDraw()).toBeUndefined()
      await drawn(worker, second)
    })

    it('keeps sending the strokes of a render the worker did not draw', async () => {
      const { worker, client } = started()
      const first = client.render(PAINTED)
      worker.reply({
        type: WorkerReplyType.Failed,
        id: requestId(worker.last),
        error: { name: 'RenderEngineError', message: 'No.' },
      })
      await expect(first).rejects.toThrow(RenderEngineError)
      const second = client.render(PAINTED)
      expect(sentStrokes(worker)).toHaveLength(1)
      await drawn(worker, second)
    })
  })

  it('fails a render whose missing images nobody can give', async () => {
    const { worker, client } = started()
    const rendered = client.render({
      nodes: [{ kind: RenderNodeKind.Image, key: 'image' }],
      targets: ['image'],
    })
    worker.reply({
      type: WorkerReplyType.Missing,
      id: requestId(worker.last),
      keys: ['image'],
    })
    await expect(rendered).rejects.toThrow(UnsentNodesError)
  })

  it('fails a render when the images it was given are still missing', async () => {
    const { worker, client } = started()
    const rendered = client.render(
      {
        nodes: [{ kind: RenderNodeKind.Image, key: 'image' }],
        targets: ['image'],
      },
      async () => new Map<string, PixelSource>(),
    )
    worker.reply({
      type: WorkerReplyType.Missing,
      id: requestId(worker.last),
      keys: ['image'],
    })
    await expect(rendered).rejects.toThrow(UnsentNodesError)
    expect(
      worker.posted.filter(
        ({ message }) => message.type === WorkerRequestType.Render,
      ),
    ).toHaveLength(1)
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
    const unasked = new FakeFrame(1, 1)
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: 9999,
      frames: [{ key: 'fill', frame: unasked }],
      timing: TIMING,
    })
    expect(unasked.closed).toBe(true)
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
