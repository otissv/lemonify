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

  it('says once it has sent a render or a surface to the worker, before the answer comes', async () => {
    const { worker, client } = started()
    const sent = vi.fn()
    const rendered = client.render(REQUEST, undefined, undefined, sent)
    expect(sent).toHaveBeenCalledTimes(1)
    worker.reply({
      type: WorkerReplyType.Rendered,
      id: requestId(worker.last),
      frames: [],
      timing: TIMING,
    })
    await rendered
    const shownSent = vi.fn()
    const shown = client.show(
      REQUEST,
      { width: 1, height: 1, places: [{ key: 'fill', left: 0, top: 0 }] },
      undefined,
      undefined,
      shownSent,
    )
    expect(shownSent).toHaveBeenCalledTimes(1)
    worker.reply({
      type: WorkerReplyType.Shown,
      id: requestId(worker.last),
      shown: true,
      timing: TIMING,
    })
    await shown
    expect(sent).toHaveBeenCalledTimes(1)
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

  it('leaves out the pixels a request carries once the worker drew them, and sends them again when it asks', async () => {
    const { worker, client } = started()
    const carried = solidPixels({ width: 1, height: 1 }, [9, 8, 7, 6])
    const mask = {
      kind: RenderNodeKind.Image,
      key: 'mask',
      source: { kind: PixelSourceKind.Pixels, pixels: carried },
    } as const
    const request: RenderRequest = { nodes: [mask], targets: ['mask'] }
    const answer = (): void => {
      worker.reply({
        type: WorkerReplyType.Rendered,
        id: requestId(worker.last),
        frames: [],
        timing: TIMING,
      })
    }
    const first = client.render(request)
    expect(worker.last).toMatchObject({ request: { nodes: [mask] } })
    answer()
    await first

    const again = client.render(request)
    expect(worker.last).toMatchObject({
      request: { nodes: [{ kind: RenderNodeKind.Image, key: 'mask' }] },
    })
    expect(worker.last).not.toMatchObject({
      request: { nodes: [{ source: expect.anything() }] },
    })
    worker.reply({
      type: WorkerReplyType.Missing,
      id: requestId(worker.last),
      keys: ['mask'],
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(worker.posted.at(-1)?.message).toMatchObject({
      request: { nodes: [mask] },
    })
    expect(worker.posted.at(-1)?.transfer).toEqual([])
    answer()
    await expect(again).resolves.toEqual(new Map())
  })

  it('keeps sending the pixels of a render the worker did not draw', async () => {
    const { worker, client } = started()
    const mask = {
      kind: RenderNodeKind.Image,
      key: 'mask',
      source: {
        kind: PixelSourceKind.Pixels,
        pixels: solidPixels({ width: 1, height: 1 }, [9, 8, 7, 6]),
      },
    } as const
    const request: RenderRequest = { nodes: [mask], targets: ['mask'] }
    const failed = client.render(request)
    worker.reply({
      type: WorkerReplyType.Failed,
      id: requestId(worker.last),
      error: { name: 'RenderEngineError', message: 'Lost the context.' },
    })
    await expect(failed).rejects.toThrow()
    void client.render(request).catch(() => undefined)
    expect(worker.last).toMatchObject({ request: { nodes: [mask] } })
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

    describe('the settled dabs of a stroke being drawn (decision 43)', () => {
      function laidChange(
        key: string,
        dabs: ReadonlyArray<number>,
        rest: ReadonlyArray<number> = [],
      ): RenderRequest {
        return {
          nodes: [
            { kind: RenderNodeKind.Image, key: 'image' },
            {
              kind: RenderNodeKind.Laid,
              key,
              input: 'image',
              width: 1,
              height: 1,
              series: 'stroke',
              draw: {
                kind: StrokeDrawKind.Lay,
                erase: false,
                colour: [1, 0, 0],
                hardness: 1,
                flow: 1,
                opacity: 1,
                clip: [0, 0, 1, 0, 1, 1, 0, 1],
                dabs: new Float32Array(dabs),
                ...(rest.length === 0 ? {} : { rest: new Float32Array(rest) }),
              },
            },
          ],
          targets: [key],
        }
      }

      function sentLaid(worker: FakeWorker, key: string): unknown {
        const { message } = worker.posted.at(-1) ?? {}
        if (message?.type !== WorkerRequestType.Render) {
          throw new Error('No render sent.')
        }
        const node = message.request.nodes.find((each) => each.key === key)
        if (node?.kind !== RenderNodeKind.Laid) return undefined
        return {
          heldDabs: node.heldDabs,
          dabs: [...(node.draw?.dabs ?? [])],
          rest: [...(node.draw?.rest ?? [])],
        }
      }

      it('sends a change without the settled dabs the worker drew of its series before, saying how many it left out', async () => {
        const { worker, client } = started()
        await drawn(worker, client.render(laidChange('one', [1, 1, 1, 1])))
        const second = client.render(
          laidChange('two', [1, 1, 1, 1, 2, 2, 1, 1], [3, 3, 1, 1]),
        )
        expect(sentLaid(worker, 'two')).toEqual({
          heldDabs: 1,
          dabs: [2, 2, 1, 1],
          rest: [3, 3, 1, 1],
        })
        await drawn(worker, second)
        const third = client.render(
          laidChange('three', [1, 1, 1, 1, 2, 2, 1, 1, 3, 3, 1, 1]),
        )
        expect(sentLaid(worker, 'three')).toEqual({
          heldDabs: 2,
          dabs: [3, 3, 1, 1],
          rest: [],
        })
        await drawn(worker, third)
      })

      it('sends all of a change’s settled dabs when the worker asks for it', async () => {
        const { worker, client } = started()
        await drawn(worker, client.render(laidChange('one', [1, 1, 1, 1])))
        const second = client.render(
          laidChange('two', [1, 1, 1, 1, 2, 2, 1, 1]),
        )
        worker.reply({
          type: WorkerReplyType.Missing,
          id: requestId(worker.last),
          keys: ['two'],
        })
        await vi.waitFor(() => {
          expect(sentLaid(worker, 'two')).toEqual({
            heldDabs: undefined,
            dabs: [1, 1, 1, 1, 2, 2, 1, 1],
            rest: [],
          })
        })
        await drawn(worker, second)
      })

      it('sends all the settled dabs of a series whose last change the worker did not draw', async () => {
        const { worker, client } = started()
        const first = client.render(laidChange('one', [1, 1, 1, 1]))
        worker.reply({
          type: WorkerReplyType.Failed,
          id: requestId(worker.last),
          error: { name: 'RenderEngineError', message: 'No.' },
        })
        await expect(first).rejects.toThrow(RenderEngineError)
        const second = client.render(
          laidChange('two', [1, 1, 1, 1, 2, 2, 1, 1]),
        )
        expect(sentLaid(worker, 'two')).toMatchObject({
          heldDabs: undefined,
          dabs: [1, 1, 1, 1, 2, 2, 1, 1],
        })
        await drawn(worker, second)
      })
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

  describe('the engine’s canvas on the page (decision 41 of the browser preview to-do)', () => {
    const SURFACE = {
      width: 1,
      height: 1,
      places: [{ key: 'fill', left: 0, top: 0 }],
    }
    /** Stands for a canvas of the page moved to the worker. */
    const PAGE_CANVAS = {} as OffscreenCanvas

    function withPage(canvas: OffscreenCanvas | undefined): {
      worker: FakeWorker
      client: ReturnType<typeof createRenderEngineClient>
      sizes: Array<{ width: number; height: number }>
    } {
      const worker = new FakeWorker()
      const sizes: Array<{ width: number; height: number }> = []
      const client = createRenderEngineClient({
        createWorker: () => worker,
        onStatus: () => undefined,
        pageCanvas: () => canvas,
        onSurfaceCanvas: (size) => {
          sizes.push(size)
        },
      })
      client.start()
      return { worker, client, sizes }
    }

    it('gives the worker a canvas of the page when an engine asks for one, moving it', () => {
      const { worker } = withPage(PAGE_CANVAS)
      worker.reply({ type: WorkerReplyType.CanvasNeeded, id: 4 })
      expect(worker.posted.at(-1)).toEqual({
        message: { type: WorkerRequestType.Canvas, id: 4, canvas: PAGE_CANVAS },
        transfer: [PAGE_CANVAS],
      })
    })

    it('answers that it has none when the page has no canvas to give', () => {
      const { worker } = withPage(undefined)
      worker.reply({ type: WorkerReplyType.CanvasNeeded, id: 0 })
      expect(worker.posted.at(-1)).toEqual({
        message: { type: WorkerRequestType.Canvas, id: 0 },
        transfer: [],
      })
      const bare = started()
      bare.worker.reply({ type: WorkerReplyType.CanvasNeeded, id: 1 })
      expect(bare.worker.last).toEqual({
        type: WorkerRequestType.Canvas,
        id: 1,
      })
    })

    it('passes on how big the worker says the canvas is', () => {
      const { worker, sizes } = withPage(PAGE_CANVAS)
      worker.reply({
        type: WorkerReplyType.SurfaceCanvas,
        size: { width: 1024, height: 2048 },
      })
      expect(sizes).toEqual([{ width: 1024, height: 2048 }])
    })

    it('sends a surface to show and answers whether the page’s canvas shows it, with no frames', async () => {
      const { worker, client } = started()
      const timed = vi.fn()
      const shown = client.show(REQUEST, SURFACE, undefined, timed)
      const message = worker.last
      expect(message).toMatchObject({
        type: WorkerRequestType.Show,
        request: REQUEST,
        surface: SURFACE,
      })
      worker.reply({
        type: WorkerReplyType.Shown,
        id: requestId(message),
        shown: true,
        timing: TIMING,
      })
      await expect(shown).resolves.toBe(true)
      expect(timed).toHaveBeenCalledWith({
        ...TIMING,
        totalMs: expect.any(Number),
      })
    })

    it('answers false, timing nothing, when the worker shows nothing', async () => {
      const { worker, client } = started()
      const timed = vi.fn()
      const shown = client.show(REQUEST, SURFACE, undefined, timed)
      worker.reply({
        type: WorkerReplyType.Shown,
        id: requestId(worker.last),
        shown: false,
        timing: TIMING,
      })
      await expect(shown).resolves.toBe(false)
      expect(timed).not.toHaveBeenCalled()
    })

    it('sends the images the worker asks for with the surface again', async () => {
      const { worker, client } = started()
      const request: RenderRequest = {
        nodes: [{ kind: RenderNodeKind.Image, key: 'photo' }],
        targets: ['photo'],
      }
      const source: PixelSource = {
        kind: PixelSourceKind.Pixels,
        pixels: solidPixels({ width: 1, height: 1 }, [1, 2, 3, 255]),
      }
      const shown = client.show(
        request,
        { ...SURFACE, places: [{ key: 'photo', left: 0, top: 0 }] },
        async () => new Map([['photo', source]]),
      )
      worker.reply({
        type: WorkerReplyType.Missing,
        id: requestId(worker.last),
        keys: ['photo'],
      })
      await vi.waitFor(() => {
        expect(worker.posted).toHaveLength(3)
      })
      expect(worker.last).toMatchObject({
        type: WorkerRequestType.Show,
        request: { nodes: [{ key: 'photo', source }] },
      })
      worker.reply({
        type: WorkerReplyType.Shown,
        id: requestId(worker.last),
        shown: true,
        timing: TIMING,
      })
      await expect(shown).resolves.toBe(true)
    })

    it('tells the worker to show nothing any more', () => {
      const { worker, client } = started()
      client.hide()
      expect(worker.last).toEqual({ type: WorkerRequestType.Hide })
    })
  })
})
