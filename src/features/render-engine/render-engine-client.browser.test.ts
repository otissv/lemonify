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

  it('renders an image sent as pixels and reads it back', async () => {
    const client = await started()
    const size = await client.render({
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
      target: 'copy',
    })
    expect(size).toEqual({ width: 2, height: 2 })
    expect((await client.readPixels('copy')).data).toEqual(PIXELS)
  })

  it('renders an image sent as a bitmap, which it closes', async () => {
    const client = await started()
    const bitmap = await createImageBitmap(
      new ImageData(new Uint8ClampedArray(PIXELS), 2, 2),
      { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
    )
    await client.render({
      nodes: [
        {
          kind: RenderNodeKind.Image,
          key: 'bitmap',
          source: { kind: PixelSourceKind.Bitmap, bitmap },
        },
      ],
      target: 'bitmap',
    })
    expect(bitmap.width).toBe(0)
    expect((await client.readPixels('bitmap')).data).toEqual(PIXELS)
  })

  it('hands back a frame of a rendered picture', async () => {
    const client = await started()
    await client.render({
      nodes: [
        {
          kind: RenderNodeKind.Pass,
          key: 'fill',
          program: RenderProgram.Fill,
          inputs: [],
          uniforms: [0, 0, 1, 1],
          width: 5,
          height: 4,
        },
      ],
      target: 'fill',
    })
    const frame = await client.frame('fill')
    expect([frame.width, frame.height]).toEqual([5, 4])
    frame.close()
  })

  it('passes on a refused request as an error', async () => {
    const client = await started()
    await expect(client.readPixels('never-rendered')).rejects.toThrow(
      'No picture has been rendered for "never-rendered".',
    )
  })
})
