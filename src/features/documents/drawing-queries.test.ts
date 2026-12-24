import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import {
  getDrawing,
  getDrawingPart,
} from '@/features/documents/documents-client'
import {
  addStroke,
  aiResultsChanged,
  drawingItemChanged,
  drawingQuery,
  everythingDrawnChanged,
  forgetPaintingsOf,
  imagesDrawnChanged,
  onDrawingChanged,
  readDrawingPart,
} from '@/features/documents/drawing-queries'
import { planLookups } from '@/features/documents/plan-lookups'
import {
  resultPreviewCopyUrl,
  sourcePreviewCopyUrl,
} from '@/features/documents/image-urls'
import type { Stroke } from '@/features/painting/stroke'
import { paintedStroke } from '@/features/painting/stroke-digest'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'
import { emptyPlanInputs } from '@/features/pipeline/plan/plan-inputs'
import type {
  PlanInputQuery,
  PlanInputs,
} from '@/features/pipeline/plan/plan-inputs'

vi.mock('@/features/documents/documents-client', () => ({
  getDrawing: vi.fn(),
  getDrawingPart: vi.fn(),
}))

const HASH = 'a'.repeat(64)
const KEY = 'b'.repeat(64)
const IMAGE = { contentHash: HASH, width: 40, height: 30 }
const DOCUMENT = 'doc-1'
const FIRST = '11111111-1111-4111-8111-111111111111'
const SECOND = '22222222-2222-4222-8222-222222222222'
const THIRD = '33333333-3333-4333-8333-333333333333'

function stroke(id: string): Stroke {
  return {
    id,
    tool: 'paint',
    colour: '#ff0000',
    brush: { size: 10, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [0, 0, 1],
      [10, 10, 1],
    ],
    clip: [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ],
  }
}

/** The server's answer to `query` when it knows `known`. */
function answerTo(query: PlanInputQuery, known: PlanInputs): PlanInputs {
  const answer = emptyPlanInputs()
  switch (query.kind) {
    case 'image':
      answer.images[query.id] = known.images[query.id] ?? null
      break
    case 'document':
      answer.documents[query.id] = known.documents[query.id] ?? null
      break
    case 'workflow':
      answer.workflows[query.id] = known.workflows[query.id] ?? null
      break
    case 'painting':
      answer.paintings[query.head] = known.paintings[query.head] ?? null
      break
    case 'ai-result':
      answer.aiResults[query.key] = known.aiResults[query.key] ?? false
      break
    case 'depth':
      answer.depths[query.digest] = known.depths[query.digest] ?? false
      break
    case 'lut':
      answer.luts[query.id] = known.luts[query.id] ?? null
      break
  }
  return answer
}

function serverKnows(known: Partial<PlanInputs>): void {
  const all = { ...emptyPlanInputs(), ...known }
  vi.mocked(getDrawingPart).mockImplementation(async (query) =>
    answerTo(query, all),
  )
}

/** What the server was asked for, one thing at a time. */
function asked(): PlanInputQuery[] {
  return vi.mocked(getDrawingPart).mock.calls.map(([query]) => query)
}

/** A tab that opened the document, which draws from `inputs`. */
async function tabWith(inputs: Partial<PlanInputs>) {
  const client = createQueryClient()
  vi.mocked(getDrawing).mockResolvedValue({ ...emptyPlanInputs(), ...inputs })
  await client.fetchQuery(drawingQuery(client, DOCUMENT))
  return client
}

/** An answer the test gives when it wants to. */
function heldBack<T>(): { promise: Promise<T>; give: (value: T) => void } {
  let give: (value: T) => void = () => undefined
  const promise = new Promise<T>((resolve) => {
    give = resolve
  })
  return { promise, give }
}

beforeEach(() => {
  vi.mocked(getDrawing).mockReset()
  vi.mocked(getDrawingPart).mockReset()
  serverKnows({})
})

describe('what the browser draws from', () => {
  it('comes with the document in one request, those that are gone included', async () => {
    const client = await tabWith({ images: { 'src-1': IMAGE, gone: null } })

    expect(
      await readDrawingPart(client, { kind: 'image', id: 'src-1' }),
    ).toEqual(IMAGE)
    expect(
      await readDrawingPart(client, { kind: 'image', id: 'gone' }),
    ).toBeNull()
    expect(asked()).toEqual([])
  })

  it('asks once for what it has not seen, even when two plans ask at once', async () => {
    serverKnows({ images: { 'src-1': IMAGE } })
    const client = createQueryClient()
    const query = { kind: 'image', id: 'src-1' } as const

    const answers = await Promise.all([
      readDrawingPart(client, query),
      readDrawingPart(client, query),
    ])
    await readDrawingPart(client, query)

    expect(answers).toEqual([IMAGE, IMAGE])
    expect(asked()).toEqual([query])
  })

  it('asks again for AI results once they changed, and for an item once it changed', async () => {
    const pipeline = createPipeline(canvasOfSize(10, 10))
    serverKnows({
      aiResults: { [KEY]: true },
      documents: { 'doc-2': pipeline },
    })
    const client = await tabWith({
      aiResults: { [KEY]: false },
      documents: { 'doc-2': null },
      images: { 'src-1': IMAGE },
    })

    aiResultsChanged(client)
    drawingItemChanged(client, 'doc-2')

    expect(await readDrawingPart(client, { kind: 'ai-result', key: KEY })).toBe(
      true,
    )
    expect(
      await readDrawingPart(client, { kind: 'document', id: 'doc-2' }),
    ).toEqual(pipeline)
    await readDrawingPart(client, { kind: 'image', id: 'src-1' })
    expect(asked()).toEqual([
      { kind: 'ai-result', key: KEY },
      { kind: 'document', id: 'doc-2' },
    ])
  })

  it('asks again when the change came while the answer was on its way', async () => {
    const client = createQueryClient()
    const old = heldBack<PlanInputs>()
    vi.mocked(getDrawingPart).mockReturnValueOnce(old.promise)
    const query = { kind: 'image', id: 'src-1' } as const
    const first = readDrawingPart(client, query)

    imagesDrawnChanged(client)
    old.give({ ...emptyPlanInputs(), images: { 'src-1': null } })
    expect(await first).toBeNull()
    serverKnows({ images: { 'src-1': IMAGE } })

    expect(await readDrawingPart(client, query)).toEqual(IMAGE)
  })

  it('waits for the whole drawing when it is on its way, rather than asking for each part', async () => {
    const client = createQueryClient()
    const whole = heldBack<PlanInputs>()
    vi.mocked(getDrawing).mockReturnValueOnce(whole.promise)
    const opening = client.fetchQuery(drawingQuery(client, DOCUMENT))
    const image = planLookups(client, DOCUMENT).source('src-1')

    whole.give({ ...emptyPlanInputs(), images: { 'src-1': IMAGE } })
    await opening

    expect(await image).toMatchObject(IMAGE)
    expect(asked()).toEqual([])
  })

  it('tells those who plan from it what changed, and never asks again for a painting', async () => {
    const first = await paintedStroke(stroke(FIRST), undefined)
    const client = await tabWith({
      images: { 'src-1': IMAGE },
      paintings: { [FIRST]: [first] },
    })
    const told = vi.fn()
    const stop = onDrawingChanged(client, told)

    everythingDrawnChanged(client)
    expect(told).toHaveBeenCalled()
    stop()
    told.mockClear()
    imagesDrawnChanged(client)

    expect(told).not.toHaveBeenCalled()
    expect(
      await readDrawingPart(client, { kind: 'painting', head: FIRST }),
    ).toEqual([first])
    expect(asked()).toEqual([])
  })
})

describe('the strokes of a painting', () => {
  it('are added as the person paints, as the server will store them', async () => {
    const first = await paintedStroke(stroke(FIRST), undefined)
    const client = await tabWith({ paintings: { [FIRST]: [first] } })

    void addStroke(client, DOCUMENT, FIRST, stroke(SECOND))
    void addStroke(client, DOCUMENT, SECOND, stroke(THIRD))
    const painting = await readDrawingPart(client, {
      kind: 'painting',
      head: THIRD,
    })

    const second = await paintedStroke(stroke(SECOND), first)
    expect(painting).toEqual([
      first,
      second,
      await paintedStroke(stroke(THIRD), second),
    ])
    expect(asked()).toEqual([])
  })

  it('leave the painting before them as it was, so an undo or a refused save shows it without a request', async () => {
    const first = await paintedStroke(stroke(FIRST), undefined)
    const client = await tabWith({ paintings: { [FIRST]: [first] } })

    await addStroke(client, DOCUMENT, FIRST, stroke(SECOND))

    const { painting } = planLookups(client, DOCUMENT)
    expect(await painting(FIRST)).toEqual([first])
    expect(await painting(SECOND)).toHaveLength(2)
    expect(asked()).toEqual([])
  })

  it('of an older painting are found in a newer one, so an undo after the document is opened again asks for nothing', async () => {
    const first = await paintedStroke(stroke(FIRST), undefined)
    const second = await paintedStroke(stroke(SECOND), first)
    const third = await paintedStroke(stroke(THIRD), second)
    const client = await tabWith({
      paintings: { [THIRD]: [first, second, third] },
    })
    const { painting } = planLookups(client, DOCUMENT)

    expect(await painting(SECOND)).toEqual([first, second])
    expect(await painting(FIRST)).toEqual([first])
    expect(asked()).toEqual([])

    forgetPaintingsOf(client, DOCUMENT)
    await painting(FIRST)
    expect(asked()).toEqual([{ kind: 'painting', head: FIRST }])
  })

  it('are kept however long nothing reads them', async () => {
    vi.useFakeTimers()
    try {
      const client = createQueryClient()
      await addStroke(client, DOCUMENT, undefined, stroke(FIRST))
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000)

      expect(
        await readDrawingPart(client, { kind: 'painting', head: FIRST }),
      ).toHaveLength(1)
      expect(asked()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('are dropped only with their own document', async () => {
    const other = '44444444-4444-4444-8444-444444444444'
    const first = await paintedStroke(stroke(FIRST), undefined)
    const client = await tabWith({ paintings: { [FIRST]: [first] } })
    await addStroke(client, DOCUMENT, FIRST, stroke(SECOND))
    await addStroke(client, 'doc-2', undefined, stroke(other))

    forgetPaintingsOf(client, DOCUMENT)

    await readDrawingPart(client, { kind: 'painting', head: other })
    expect(asked()).toEqual([])
    await readDrawingPart(client, { kind: 'painting', head: FIRST })
    await readDrawingPart(client, { kind: 'painting', head: SECOND })
    expect(asked()).toEqual([
      { kind: 'painting', head: FIRST },
      { kind: 'painting', head: SECOND },
    ])
  })

  it('are asked of the server when they could not be added', async () => {
    const first = await paintedStroke(stroke(FIRST), undefined)
    const second = await paintedStroke(stroke(SECOND), first)
    serverKnows({ paintings: { [SECOND]: [first, second] } })
    const client = createQueryClient()

    await addStroke(client, DOCUMENT, FIRST, stroke(SECOND))

    expect(
      await readDrawingPart(client, { kind: 'painting', head: SECOND }),
    ).toEqual([first, second])
    expect(asked()).toEqual([
      { kind: 'painting', head: FIRST },
      { kind: 'painting', head: SECOND },
    ])
  })

  it('do not fail the brush when the painting before them cannot be read', async () => {
    vi.mocked(getDrawingPart).mockRejectedValue(
      Object.assign(new Error('refused'), { status: 403 }),
    )
    const client = createQueryClient()

    await expect(
      addStroke(client, DOCUMENT, FIRST, stroke(SECOND)),
    ).resolves.toBeUndefined()
    await expect(
      readDrawingPart(client, { kind: 'painting', head: SECOND }),
    ).rejects.toThrow('refused')
  })
})

describe('planning in the browser', () => {
  it('names each image by its preview copy, with its content hash and size', async () => {
    const client = await tabWith({
      images: { 'src-1': IMAGE, gone: null },
      aiResults: { [KEY]: true },
    })
    const lookups = planLookups(client, DOCUMENT)

    expect(await lookups.source('src-1')).toEqual({
      ...IMAGE,
      path: sourcePreviewCopyUrl('src-1'),
    })
    expect(await lookups.source('gone')).toBeUndefined()
    expect(await lookups.aiResultPath(KEY)).toBe(resultPreviewCopyUrl(KEY))
  })

  it('draws a document a layer uses from the pipeline it holds', async () => {
    const blur = createSharpStep('blur', { sigma: 1 })
    const pipeline = { ...createPipeline(canvasOfSize(10, 10)), steps: [blur] }
    const client = await tabWith({ documents: { 'doc-2': pipeline } })

    expect(
      await planLookups(client, DOCUMENT).used({
        kind: 'document',
        documentId: 'doc-2',
      }),
    ).toEqual({ canvas: pipeline.canvas, steps: [blur] })
  })
})
