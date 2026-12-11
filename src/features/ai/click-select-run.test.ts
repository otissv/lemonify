import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { JobKind, JobState } from '@/server/jobs/job-types'

const calls: string[] = []
const queueClickSelect = vi.fn()
const queueClickSelectPreview = vi.fn()
const clickSelectLayerPicture = vi.fn()
const addClickSelectMatte = vi.fn()
const waitForJob = vi.fn()
const followJob = vi.fn()
const cancelJob = vi.fn()
const browserSegment = vi.fn()
const forgetBrowserPictures = vi.fn()

vi.mock('@/features/ai/click-select-functions', () => ({
  queueClickSelect,
  queueClickSelectPreview,
  clickSelectLayerPicture,
  addClickSelectMatte,
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob, followJob }))
vi.mock('@/features/jobs/job-functions', () => ({ cancelJob }))
vi.mock('@/features/ai/browser-segment', () => ({
  browserSegment,
  forgetBrowserPictures,
}))
vi.mock('@/features/ai/browser-pictures', () => ({
  base64Of: (bytes: Uint8Array) => `b64:${bytes.length}`,
  bytesOf: (text: string) => new TextEncoder().encode(text),
  decodedPixels: async () => ({
    data: new Uint8ClampedArray(16),
    width: 2,
    height: 2,
  }),
  decodedGreys: async () => ({
    greys: Uint8Array.of(1, 2, 3, 4),
    width: 2,
    height: 2,
  }),
  encodedMatte: async (greys: Uint8Array) => Uint8Array.of(...greys, 9),
}))

const { ClickSelectRun, ClickSelectError } = await import(
  './click-select-run.ts'
)

const TARGET = { documentId: 'doc', stepId: 'step', fromId: 'layer' }
const CLICK = { points: [{ x: 1, y: 1, include: true }] }

function job(
  state: JobState,
  result: unknown = null,
  error: string | null = null,
) {
  return { id: 'job-1', kind: JobKind.AiMaskPreview, state, result, error }
}

describe('Click to select on the website (AI tools decisions 7 and 13)', () => {
  beforeEach(() => {
    calls.length = 0
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url)
      return new Response(new Uint8Array([1]), {
        headers: { 'content-type': 'image/webp' },
      })
    })
    queueClickSelectPreview.mockResolvedValue({ id: 'job-1' })
    queueClickSelect.mockResolvedValue({ id: 'job-2' })
    waitForJob.mockResolvedValue(
      job(JobState.Done, {
        kind: JobKind.AiMaskPreview,
        key: 'a'.repeat(64),
        width: 2,
        height: 2,
        left: 3,
        top: 4,
      }),
    )
    followJob.mockResolvedValue({ ...job(JobState.Done), kind: JobKind.AiMask })
    clickSelectLayerPicture.mockResolvedValue({
      picture: 'png',
      left: 1,
      top: 0,
    })
    browserSegment.mockResolvedValue(Uint8Array.of(5, 6, 7, 8))
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  it('previews on the server: queues a preview Job and reads the mask it kept', async () => {
    const run = new ClickSelectRun(TARGET, { browser: false })
    const shown = await run.preview(
      CLICK,
      new AbortController().signal,
      () => {},
    )
    expect(queueClickSelectPreview).toHaveBeenCalledWith({
      data: { ...TARGET, prompt: CLICK },
    })
    expect(calls).toEqual([
      `/api/documents/doc/renders/mask-preview/${'a'.repeat(64)}`,
    ])
    expect(shown).toEqual({
      greys: Uint8Array.of(1, 2, 3, 4),
      width: 2,
      height: 2,
      left: 3,
      top: 4,
    })
  })

  it('stops the preview Job when the person clicks again before it ends', async () => {
    const controller = new AbortController()
    waitForJob.mockImplementation(async () => {
      controller.abort()
      return undefined
    })
    const run = new ClickSelectRun(TARGET, { browser: false })
    expect(
      await run.preview(CLICK, controller.signal, () => {}),
    ).toBeUndefined()
    expect(cancelJob).toHaveBeenCalledWith({ data: { id: 'job-1' } })
  })

  it('says the preview failed with the reason the server gave', async () => {
    waitForJob.mockResolvedValue(
      job(JobState.Failed, null, 'Click to select failed.'),
    )
    const run = new ClickSelectRun(TARGET, { browser: false })
    await expect(
      run.preview(CLICK, new AbortController().signal, () => {}),
    ).rejects.toThrow(ClickSelectError)
  })

  it('applies on the server: queues the Job that adds the selection to the mask', async () => {
    const run = new ClickSelectRun(TARGET, { browser: false })
    await run.apply(
      CLICK,
      { mode: 'subtract', strength: 50 },
      new AbortController().signal,
      () => {},
    )
    expect(queueClickSelect).toHaveBeenCalledWith({
      data: { ...TARGET, prompt: CLICK, mode: 'subtract', strength: 50 },
    })
    expect(followJob).toHaveBeenCalled()
  })

  it("previews in the browser on the layer's pixels, read once for every click", async () => {
    const run = new ClickSelectRun(TARGET, { browser: true })
    await run.preview(CLICK, new AbortController().signal, () => {})
    const shown = await run.preview(
      { points: [...CLICK.points, { x: 0, y: 0, include: false }] },
      new AbortController().signal,
      () => {},
    )
    await run.preview(CLICK, new AbortController().signal, () => {})
    expect(clickSelectLayerPicture).toHaveBeenCalledTimes(1)
    expect(clickSelectLayerPicture).toHaveBeenCalledWith({
      data: { documentId: 'doc', layerId: 'layer' },
    })
    expect(browserSegment).toHaveBeenCalledTimes(3)
    expect(shown).toEqual({
      greys: Uint8Array.of(5, 6, 7, 8),
      width: 2,
      height: 2,
      left: 1,
      top: 0,
    })
    expect(browserSegment.mock.calls[0]?.[4]).toEqual({
      points: [{ x: 0, y: 1, include: true }],
    })
    expect(queueClickSelectPreview).not.toHaveBeenCalled()
  })

  it('applies in the browser by sending what it selected for those clicks', async () => {
    const run = new ClickSelectRun(TARGET, { browser: true })
    await run.apply(
      CLICK,
      { mode: 'add', strength: 100 },
      new AbortController().signal,
      () => {},
    )
    expect(addClickSelectMatte).toHaveBeenCalledWith({
      data: {
        request: { ...TARGET, prompt: CLICK, mode: 'add', strength: 100 },
        matte: 'b64:5',
      },
    })
    expect(queueClickSelect).not.toHaveBeenCalled()
  })

  it("reads the layer's pixels again once the layer changes", async () => {
    const run = new ClickSelectRun(TARGET, { browser: true })
    await run.preview(CLICK, new AbortController().signal, () => {})
    run.forgetLayer()
    await run.preview(CLICK, new AbortController().signal, () => {})
    expect(clickSelectLayerPicture).toHaveBeenCalledTimes(2)
    expect(browserSegment).toHaveBeenCalledTimes(2)
  })

  it('frees the pictures the browser encoded when it closes', async () => {
    const run = new ClickSelectRun(TARGET, { browser: true })
    await run.close()
    expect(forgetBrowserPictures).toHaveBeenCalled()
  })
})
