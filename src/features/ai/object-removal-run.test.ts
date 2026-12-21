import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NOTHING_TO_REMOVE } from '@/features/ai/object-area'
import { JobKind, JobState } from '@/server/jobs/job-types'

const queueObjectRemoval = vi.fn()
const objectRemovalLayerPicture = vi.fn()
const addObjectRemovalFill = vi.fn()
const followJob = vi.fn()
const cancelJob = vi.fn()
const browserInpaint = vi.fn()

vi.mock('@/features/ai/object-removal-functions', () => ({
  queueObjectRemoval,
  objectRemovalLayerPicture,
  addObjectRemovalFill,
}))
vi.mock('@/features/jobs/follow-job', () => ({ followJob }))
vi.mock('@/features/jobs/job-functions', () => ({ cancelJob }))
vi.mock('@/features/ai/browser-inpaint', () => ({ browserInpaint }))
vi.mock('@/features/ai/browser-pictures', () => ({
  base64Of: (bytes: Uint8Array) => `b64:${bytes.length}`,
  bytesOf: (text: string) => new TextEncoder().encode(text),
  decodedPixels: async () => ({
    data: new Uint8ClampedArray(4 * 4 * 4),
    width: 4,
    height: 4,
  }),
  encodedPicture: async (pixels: Uint8Array) =>
    Uint8Array.of(...pixels.subarray(0, 2)),
}))

const { ObjectRemovalRun, ObjectRemovalError, ObjectRemovalPhase } =
  await import('./object-removal-run.ts')

const PLACE = { documentId: 'doc', layerId: 'layer' }
const AREA = {
  strokes: [],
  rectangles: [{ left: 11, top: 21, width: 2, height: 2 }],
}

describe('Object removal on the website (AI tools decisions 17 and 19)', () => {
  beforeEach(() => {
    queueObjectRemoval.mockResolvedValue({ id: 'job-1' })
    followJob.mockResolvedValue({
      id: 'job-1',
      kind: JobKind.AiLayer,
      state: JobState.Done,
      error: null,
    })
    objectRemovalLayerPicture.mockResolvedValue({
      picture: 'png',
      left: 10,
      top: 20,
    })
    browserInpaint.mockResolvedValue({
      left: 0,
      top: 0,
      width: 4,
      height: 4,
      data: Uint8Array.of(7, 8, 9, 255),
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('on the server, queues the Job and follows it to the end', async () => {
    const seen: Array<[string, number]> = []
    await new ObjectRemovalRun(PLACE, { browser: false }).apply(
      AREA,
      new AbortController().signal,
      (phase, fraction) => seen.push([phase, fraction]),
    )
    expect(queueObjectRemoval).toHaveBeenCalledWith({
      data: { ...PLACE, area: AREA },
    })
    expect(followJob).toHaveBeenCalledWith(
      'job-1',
      expect.any(AbortSignal),
      expect.any(Function),
    )
    followJob.mock.calls[0]?.[2]({ progress: 0.5 })
    expect(seen).toEqual([[ObjectRemovalPhase.Working, 0.5]])
    expect(browserInpaint).not.toHaveBeenCalled()
  })

  it("says why the server's Job failed", async () => {
    followJob.mockResolvedValue({
      id: 'job-1',
      state: JobState.Failed,
      error: 'Object removal failed.',
    })
    await expect(
      new ObjectRemovalRun(PLACE, { browser: false }).apply(
        AREA,
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow(ObjectRemovalError)
  })

  it('cancels the Job when the person stops waiting', async () => {
    const stop = new AbortController()
    followJob.mockImplementation(async () => {
      stop.abort()
      return undefined
    })
    await new ObjectRemovalRun(PLACE, { browser: false }).apply(
      AREA,
      stop.signal,
      () => {},
    )
    expect(cancelJob).toHaveBeenCalledWith({ data: { id: 'job-1' } })
  })

  it("in the browser, fills the area on the layer's own pixels and hands the fill to the core", async () => {
    await new ObjectRemovalRun(PLACE, { browser: true }).apply(
      AREA,
      new AbortController().signal,
      () => {},
    )
    expect(objectRemovalLayerPicture).toHaveBeenCalledWith({ data: PLACE })
    const greys = browserInpaint.mock.calls[0]?.[4] as Uint8Array
    expect([...greys].filter((grey) => grey > 0)).toHaveLength(4)
    expect(greys[1 * 4 + 1]).toBe(255)
    expect(addObjectRemovalFill).toHaveBeenCalledWith({
      data: { request: { ...PLACE, area: AREA }, fill: 'b64:2' },
    })
    expect(queueObjectRemoval).not.toHaveBeenCalled()
  })

  it('in the browser, refuses an area off the layer before running the model', async () => {
    const off = {
      strokes: [],
      rectangles: [{ left: 0, top: 0, width: 2, height: 2 }],
    }
    await expect(
      new ObjectRemovalRun(PLACE, { browser: true }).apply(
        off,
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow(NOTHING_TO_REMOVE)
    expect(browserInpaint).not.toHaveBeenCalled()
  })

  it('in the browser, adds nothing once stopped', async () => {
    const stop = new AbortController()
    browserInpaint.mockImplementation(async () => {
      stop.abort()
      return { left: 0, top: 0, width: 1, height: 1, data: new Uint8Array(4) }
    })
    await new ObjectRemovalRun(PLACE, { browser: true }).apply(
      AREA,
      stop.signal,
      () => {},
    )
    expect(addObjectRemovalFill).not.toHaveBeenCalled()
  })
})
