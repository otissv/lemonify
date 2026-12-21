import { afterEach, describe, expect, it } from 'vitest'

import { EngineStatus } from '@/features/render-engine/engine-kind'
import {
  createRenderEngineClient,
  createRenderWorker,
} from '@/features/render-engine/render-engine-client'
import type { RenderEngineClient } from '@/features/render-engine/render-engine-client'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import { RenderProgram } from '@/features/render-engine/programs'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import {
  expectedEngine,
  waitFor,
} from '@/features/render-engine/testing/browser/engines-under-test'

let clients: RenderEngineClient[] = []

afterEach(() => {
  for (const client of clients) client.stop()
  clients = []
})

function start(): { client: RenderEngineClient; statuses: EngineStatus[] } {
  const statuses: EngineStatus[] = []
  const client = createRenderEngineClient({
    createWorker: createRenderWorker,
    onStatus: (status) => {
      statuses.push(status)
    },
  })
  clients.push(client)
  client.start()
  return { client, statuses }
}

async function started(): Promise<RenderEngineClient> {
  const { client, statuses } = start()
  await waitFor(() => statuses.at(-1) !== EngineStatus.Starting, 15_000)
  return client
}

const PIXELS = new Uint8Array([
  255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 9, 9, 9, 9,
])

describe('the engine in its Web Worker, on an OffscreenCanvas', () => {
  it('starts the engine this browser should run', async () => {
    const { statuses } = start()
    await waitFor(() => statuses.at(-1) !== EngineStatus.Starting, 15_000)
    expect(statuses).toEqual([EngineStatus.Starting, expectedEngine()])
  })
})

/** Closes the frames a render handed back that a test does not draw. */
function closeAll(frames: ReadonlyMap<string, ImageBitmap>): void {
  for (const frame of frames.values()) frame.close()
}

describe('the engine in its Web Worker, rendering', () => {
  it('hands back a frame of each target, each once, by its key', async () => {
    const client = await started()
    const fill = (key: string, width: number) => ({
      kind: RenderNodeKind.Pass,
      key,
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 1, 1],
      width,
      height: 4,
    })
    const frames = await client.render({
      nodes: [fill('wide', 5), fill('narrow', 2)],
      targets: ['wide', 'narrow', 'wide'],
    })
    expect(
      [...frames].map(([key, frame]) => [key, frame.width, frame.height]),
    ).toEqual([
      ['wide', 5, 4],
      ['narrow', 2, 4],
    ])
    closeAll(frames)
  })
})

describe('the engine in its Web Worker, on a canvas of the page (decision 41)', () => {
  const BLUE_FILL = {
    kind: RenderNodeKind.Pass,
    key: 'blue',
    program: RenderProgram.Fill,
    inputs: [],
    uniforms: [0, 0, 1, 1],
    width: 2,
    height: 2,
  }
  const SURFACE = {
    width: 4,
    height: 4,
    places: [{ key: 'blue', left: 1, top: 1 }],
  }

  /** The pixel the page's canvas shows at a place, as the page would draw it. */
  function shownAt(element: HTMLCanvasElement, x: number, y: number): number[] {
    const copy = document.createElement('canvas')
    copy.width = 1
    copy.height = 1
    const context = copy.getContext('2d')
    if (context === null) throw new Error('No 2D context.')
    context.drawImage(element, x, y, 1, 1, 0, 0, 1, 1)
    return [...context.getImageData(0, 0, 1, 1).data]
  }

  async function startedOnPage(): Promise<{
    client: RenderEngineClient
    element: HTMLCanvasElement
    sizes: Array<{ width: number; height: number }>
  }> {
    const element = document.createElement('canvas')
    document.body.append(element)
    const statuses: EngineStatus[] = []
    const sizes: Array<{ width: number; height: number }> = []
    const client = createRenderEngineClient({
      createWorker: createRenderWorker,
      onStatus: (status) => {
        statuses.push(status)
      },
      pageCanvas: () => element.transferControlToOffscreen(),
      onSurfaceCanvas: (size) => {
        sizes.push(size)
      },
    })
    clients.push(client)
    client.start()
    await waitFor(() => statuses.at(-1) !== EngineStatus.Starting, 15_000)
    expect(statuses.at(-1)).toBe(expectedEngine())
    return { client, element, sizes }
  }

  it('shows a surface on the page’s canvas with no frame read back, keeps it through a render, and clears it when hidden', async () => {
    const { client, element, sizes } = await startedOnPage()
    try {
      const request = { nodes: [BLUE_FILL], targets: ['blue'] }
      expect(await client.show(request, SURFACE)).toBe(true)
      expect(sizes).toHaveLength(1)
      await waitFor(() => shownAt(element, 2, 2)[2] === 255)
      expect(shownAt(element, 1, 1)).toEqual([0, 0, 255, 255])
      expect(shownAt(element, 0, 0)).toEqual([0, 0, 0, 0])
      expect(shownAt(element, 3, 3)).toEqual([0, 0, 0, 0])

      const frames = await client.render({
        nodes: [{ ...BLUE_FILL, key: 'red', uniforms: [1, 0, 0, 1], width: 8 }],
        targets: ['red'],
      })
      closeAll(frames)
      await new Promise((resolve) => requestAnimationFrame(resolve))
      await new Promise((resolve) => requestAnimationFrame(resolve))
      expect(shownAt(element, 1, 1)).toEqual([0, 0, 255, 255])
      expect(shownAt(element, 0, 0)).toEqual([0, 0, 0, 0])

      client.hide()
      await waitFor(() => shownAt(element, 1, 1)[3] === 0)
    } finally {
      element.remove()
    }
  })

  it('shows nothing when the page gave it no canvas', async () => {
    const client = await started()
    expect(
      await client.show({ nodes: [BLUE_FILL], targets: ['blue'] }, SURFACE),
    ).toBe(false)
  })
})

describe('the engine in its Web Worker, reading back', () => {
  it('renders an image sent as pixels and reads it back', async () => {
    const client = await started()
    const frames = await client.render({
      nodes: [
        {
          kind: RenderNodeKind.Image,
          key: 'image',
          source: {
            kind: PixelSourceKind.Pixels,
            pixels: { width: 2, height: 2, data: PIXELS.slice() },
          },
        },
        {
          kind: RenderNodeKind.Pass,
          key: 'copy',
          program: RenderProgram.Copy,
          inputs: ['image'],
          uniforms: [],
          width: 2,
          height: 2,
        },
      ],
      targets: ['copy'],
    })
    expect(frames.get('copy')).toMatchObject({ width: 2, height: 2 })
    closeAll(frames)
    expect((await client.readPixels('copy')).data).toEqual(PIXELS)
  })

  it('renders an image sent as a bitmap, which it closes', async () => {
    const client = await started()
    const bitmap = await createImageBitmap(
      new ImageData(new Uint8ClampedArray(PIXELS), 2, 2),
      { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
    )
    closeAll(
      await client.render({
        nodes: [
          {
            kind: RenderNodeKind.Image,
            key: 'bitmap',
            source: { kind: PixelSourceKind.Bitmap, bitmap },
          },
        ],
        targets: ['bitmap'],
      }),
    )
    expect(bitmap.width).toBe(0)
    expect((await client.readPixels('bitmap')).data).toEqual(PIXELS)
  })

  it('asks for an image sent without pixels only when it does not keep it', async () => {
    const client = await started()
    const asked: string[][] = []
    const supply = async (keys: ReadonlyArray<string>) => {
      asked.push([...keys])
      return new Map([
        [
          'asked',
          {
            kind: PixelSourceKind.Pixels,
            pixels: { width: 2, height: 2, data: PIXELS.slice() },
          },
        ],
      ])
    }
    const request = {
      nodes: [{ kind: RenderNodeKind.Image, key: 'asked' }],
      targets: ['asked'],
    }
    closeAll(await client.render(request, supply))
    closeAll(await client.render(request, supply))
    expect(asked).toEqual([['asked']])
    expect((await client.readPixels('asked')).data).toEqual(PIXELS)
  })

  it('draws an image the request carries as pixels when it has to ask for another', async () => {
    const client = await started()
    const supply = async () =>
      new Map([
        [
          'tile',
          {
            kind: PixelSourceKind.Pixels,
            pixels: { width: 2, height: 2, data: PIXELS.slice() },
          },
        ],
      ])
    const carried = PIXELS.slice()
    const frames = await client.render(
      {
        nodes: [
          { kind: RenderNodeKind.Image, key: 'tile' },
          {
            kind: RenderNodeKind.Image,
            key: 'mask',
            source: {
              kind: PixelSourceKind.Pixels,
              pixels: { width: 2, height: 2, data: carried },
            },
          },
        ],
        targets: ['tile', 'mask'],
      },
      supply,
    )
    closeAll(frames)
    expect((await client.readPixels('mask')).data).toEqual(PIXELS)
    expect((await client.readPixels('tile')).data).toEqual(PIXELS)
  })

  it('passes on a refused request as an error', async () => {
    const client = await started()
    await expect(client.readPixels('never-rendered')).rejects.toThrow(
      'No picture has been rendered for "never-rendered".',
    )
  })
})
