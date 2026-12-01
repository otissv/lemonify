import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import type { ServerPicture } from '@/features/documents/document-render'
import {
  StartSourceKind,
  drawEnginePicture,
  engineStatusOf,
  startSourceOf,
} from '@/features/documents/engine-drawing'
import { previewImageUrl } from '@/features/documents/image-urls'
import { loadPicture } from '@/features/documents/load-picture'
import { StepViewPart } from '@/features/overlay/step-view'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import type { RenderEngineClient } from '@/features/render-engine/render-engine-client'

vi.mock('@/features/documents/load-picture', () => ({ loadPicture: vi.fn() }))

const SERVER_KEY = 'a'.repeat(64)
const OTHER_KEY = 'b'.repeat(64)

function bitmap(width: number, height: number) {
  return { width, height, close: vi.fn() } as unknown as ImageBitmap & {
    close: ReturnType<typeof vi.fn>
  }
}

function plan(start: BrowserRenderPlan['start']): BrowserRenderPlan {
  return {
    scale: 1,
    start,
    steps: [],
    pending: [],
    standIns: [],
    waitingLayerIds: [],
    skipped: [],
  }
}

const CANVAS_PLAN = plan({
  kind: BrowserStartKind.Canvas,
  canvas: canvasOfSize(40, 30),
})
const SERVER_PLAN = plan({
  kind: BrowserStartKind.Server,
  throughStepId: 'step-2',
  key: SERVER_KEY,
})

function client(frame = bitmap(40, 30)) {
  const fake = {
    start: vi.fn(),
    stop: vi.fn(),
    render: vi.fn().mockResolvedValue({ width: 40, height: 30 }),
    readPixels: vi.fn(),
    frame: vi.fn().mockResolvedValue(frame),
  } satisfies RenderEngineClient
  return fake
}

function server(overrides: Partial<ServerPicture> = {}): ServerPicture {
  return {
    status: PreviewStatus.Ready,
    throughStepId: 'step-2',
    key: SERVER_KEY,
    size: { width: 400, height: 300 },
    ...overrides,
  }
}

beforeEach(() => {
  vi.mocked(loadPicture).mockResolvedValue({
    bitmap: bitmap(400, 300),
    size: { width: 400, height: 300 },
  })
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('where the engine picture starts from', () => {
  it('is the blank canvas, with nothing to fetch', () => {
    expect(startSourceOf('doc', CANVAS_PLAN, undefined)).toEqual({
      kind: StartSourceKind.Canvas,
    })
  })

  it('is an AI result’s preview copy', () => {
    const start = startSourceOf(
      'doc',
      plan({
        kind: BrowserStartKind.Image,
        path: '/api/preview-copies/results/k',
      }),
      undefined,
    )

    expect(start).toEqual({
      kind: StartSourceKind.Url,
      url: '/api/preview-copies/results/k',
      key: 'image:/api/preview-copies/results/k',
    })
  })

  it('is the server’s last picture through the same step, even one made before the latest change', () => {
    const start = startSourceOf('doc', SERVER_PLAN, server({ key: OTHER_KEY }))

    expect(start).toEqual({
      kind: StartSourceKind.Url,
      url: previewImageUrl('doc', OTHER_KEY),
      key: `server:${OTHER_KEY}`,
      size: { width: 400, height: 300 },
    })
  })

  it('is not there yet when the server has no picture through that step', () => {
    expect(startSourceOf('doc', SERVER_PLAN, undefined)).toBeUndefined()
    expect(
      startSourceOf('doc', SERVER_PLAN, server({ throughStepId: 'step-1' })),
    ).toBeUndefined()
  })
})

describe('whether the engine picture is up to date (decision 5)', () => {
  it('is, when the browser draws it all', () => {
    expect(engineStatusOf(CANVAS_PLAN, undefined)).toEqual({
      status: PreviewStatus.Ready,
    })
  })

  it('is rendering while the server’s part is not the one the plan needs', () => {
    expect(engineStatusOf(SERVER_PLAN, undefined).status).toBe(
      PreviewStatus.Rendering,
    )
    expect(engineStatusOf(SERVER_PLAN, server({ key: OTHER_KEY })).status).toBe(
      PreviewStatus.Rendering,
    )
    expect(
      engineStatusOf(SERVER_PLAN, server({ status: PreviewStatus.Rendering }))
        .status,
    ).toBe(PreviewStatus.Rendering)
    expect(engineStatusOf(SERVER_PLAN, server())).toEqual({
      status: PreviewStatus.Ready,
    })
  })

  it('has failed when the server could not make its part', () => {
    expect(
      engineStatusOf(
        SERVER_PLAN,
        server({ status: PreviewStatus.Failed, error: 'Broken.' }),
      ),
    ).toEqual({ status: PreviewStatus.Failed, error: 'Broken.' })
  })
})

describe('drawing the engine picture (section 4 of the browser preview to-do)', () => {
  it('draws a blank canvas without fetching anything', async () => {
    const engine = client()
    const view = { stepId: 's', part: StepViewPart.Output }

    const frame = await drawEnginePicture(
      { plan: CANVAS_PLAN, view, start: { kind: StartSourceKind.Canvas } },
      engine,
      new AbortController().signal,
    )

    expect(loadPicture).not.toHaveBeenCalled()
    expect(engine.render).toHaveBeenCalledWith({
      nodes: [expect.objectContaining({ key: 'fill:40x30:transparent' })],
      target: 'fill:40x30:transparent',
    })
    expect(engine.frame).toHaveBeenCalledWith('fill:40x30:transparent')
    expect(frame).toMatchObject({
      key: 'fill:40x30:transparent',
      size: { width: 40, height: 30 },
      view,
    })
  })

  it('fetches the server’s picture and shows it at the size of what it shows', async () => {
    const engine = client()
    const url = previewImageUrl('doc', SERVER_KEY)

    const frame = await drawEnginePicture(
      {
        plan: SERVER_PLAN,
        view: undefined,
        start: {
          kind: StartSourceKind.Url,
          url,
          key: `server:${SERVER_KEY}`,
          size: { width: 800, height: 600 },
        },
      },
      engine,
      new AbortController().signal,
    )

    expect(loadPicture).toHaveBeenCalledWith(url, expect.any(AbortSignal))
    expect(engine.render.mock.calls[0]?.[0].target).toBe(`server:${SERVER_KEY}`)
    expect(frame?.size).toEqual({ width: 800, height: 600 })
  })

  it('frees what it fetched and draws nothing once it is no longer wanted', async () => {
    const fetched = bitmap(400, 300)
    vi.mocked(loadPicture).mockResolvedValue({
      bitmap: fetched,
      size: { width: 400, height: 300 },
    })
    const engine = client()
    const leaving = new AbortController()
    vi.mocked(loadPicture).mockImplementationOnce(async () => {
      leaving.abort()
      return { bitmap: fetched, size: { width: 400, height: 300 } }
    })

    const frame = await drawEnginePicture(
      {
        plan: SERVER_PLAN,
        view: undefined,
        start: { kind: StartSourceKind.Url, url: '/x', key: 'server:x' },
      },
      engine,
      leaving.signal,
    )

    expect(frame).toBeUndefined()
    expect(fetched.close).toHaveBeenCalled()
    expect(engine.render).not.toHaveBeenCalled()
  })

  it('frees a frame drawn for a picture no longer wanted', async () => {
    const drawn = bitmap(40, 30)
    const engine = client(drawn)
    const leaving = new AbortController()
    engine.frame.mockImplementationOnce(async () => {
      leaving.abort()
      return drawn
    })

    const frame = await drawEnginePicture(
      {
        plan: CANVAS_PLAN,
        view: undefined,
        start: { kind: StartSourceKind.Canvas },
      },
      engine,
      leaving.signal,
    )

    expect(frame).toBeUndefined()
    expect(drawn.close).toHaveBeenCalled()
  })

  it('frees what it fetched when the plan cannot be drawn from it', async () => {
    const fetched = bitmap(400, 300)
    vi.mocked(loadPicture).mockResolvedValue({
      bitmap: fetched,
      size: { width: 400, height: 300 },
    })

    await expect(
      drawEnginePicture(
        {
          plan: CANVAS_PLAN,
          view: undefined,
          start: { kind: StartSourceKind.Url, url: '/x', key: 'image:/x' },
        },
        client(),
        new AbortController().signal,
      ),
    ).rejects.toThrow('starts from a blank canvas')
    expect(fetched.close).toHaveBeenCalled()
  })
})
