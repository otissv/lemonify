import { describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import { paintedStroke } from '@/features/painting/stroke-digest'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'
import {
  PlanInputCache,
  browserLookups,
} from '@/features/pipeline/plan/plan-input-cache'
import { emptyPlanInputs } from '@/features/pipeline/plan/plan-inputs'
import type {
  PlanInputQuery,
  PlanInputs,
} from '@/features/pipeline/plan/plan-inputs'
import {
  resultPreviewCopyUrl,
  sourcePreviewCopyUrl,
} from '@/features/documents/image-urls'

const HASH = 'a'.repeat(64)
const KEY = 'b'.repeat(64)
const IMAGE = { contentHash: HASH, width: 40, height: 30 }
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

/** A server that answers from `known`, counting what it was asked. */
function server(known: PlanInputs) {
  const asked: PlanInputQuery[] = []
  async function fetch(query: PlanInputQuery): Promise<PlanInputs> {
    asked.push(query)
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
    }
    return answer
  }
  return { asked, fetch }
}

describe('PlanInputCache', () => {
  it('answers from what it was given, without asking the server', async () => {
    const { asked, fetch } = server(emptyPlanInputs())
    const cache = new PlanInputCache(fetch)
    cache.add({ ...emptyPlanInputs(), images: { 'src-1': IMAGE, gone: null } })

    expect(await cache.image('src-1')).toEqual(IMAGE)
    expect(await cache.image('gone')).toBeUndefined()
    expect(asked).toEqual([])
  })

  it('asks the server once for what it has not seen, even when two plans ask at once', async () => {
    const known = { ...emptyPlanInputs(), images: { 'src-1': IMAGE } }
    const { asked, fetch } = server(known)
    const cache = new PlanInputCache(fetch)

    const [one, two] = await Promise.all([
      cache.image('src-1'),
      cache.image('src-1'),
    ])
    await cache.image('src-1')

    expect(one).toEqual(IMAGE)
    expect(two).toEqual(IMAGE)
    expect(asked).toEqual([{ kind: 'image', id: 'src-1' }])
  })

  it('asks again for AI results once they changed, and for an item once its picture changed', async () => {
    const pipeline = createPipeline(canvasOfSize(10, 10))
    const known = {
      ...emptyPlanInputs(),
      aiResults: { [KEY]: true },
      documents: { 'doc-2': pipeline },
    }
    const { asked, fetch } = server(known)
    const cache = new PlanInputCache(fetch)
    cache.add({
      ...emptyPlanInputs(),
      aiResults: { [KEY]: false },
      documents: { 'doc-2': null },
    })

    cache.forgetAiResults()
    cache.forgetItem('doc-2')

    expect(await cache.aiResult(KEY)).toBe(true)
    expect(await cache.document('doc-2')).toEqual(pipeline)
    expect(asked).toEqual([
      { kind: 'ai-result', key: KEY },
      { kind: 'document', id: 'doc-2' },
    ])
  })

  it('tells those who plan from it when it forgot something, and keeps paintings when it forgets what can change', async () => {
    const { asked, fetch } = server(emptyPlanInputs())
    const cache = new PlanInputCache(fetch)
    const first = await paintedStroke(stroke(FIRST), undefined)
    cache.add({
      ...emptyPlanInputs(),
      images: { 'src-1': IMAGE },
      paintings: { [FIRST]: [first] },
    })
    let told = 0
    const stop = cache.subscribe(() => {
      told += 1
    })

    cache.forgetChangeable()
    cache.forgetImages()
    stop()
    cache.forgetAiResults()

    expect(told).toBe(2)
    expect(await cache.painting(FIRST)).toEqual([first])
    expect(await cache.image('src-1')).toBeUndefined()
    expect(asked).toEqual([{ kind: 'image', id: 'src-1' }])
  })

  it('adds a stroke the person paints to the painting it holds, as the server will store it', async () => {
    const { asked, fetch } = server(emptyPlanInputs())
    const cache = new PlanInputCache(fetch)
    const first = await paintedStroke(stroke(FIRST), undefined)
    cache.add({ ...emptyPlanInputs(), paintings: { [FIRST]: [first] } })

    await cache.addStroke(FIRST, stroke(SECOND))
    await cache.addStroke(undefined, stroke(FIRST))

    expect(await cache.painting(SECOND)).toEqual([
      first,
      await paintedStroke(stroke(SECOND), first),
    ])
    expect(await cache.painting(FIRST)).toEqual([first])
    expect(asked).toEqual([])
  })

  it('plans strokes painted one after another before any is digested, without asking the server', async () => {
    const { asked, fetch } = server(emptyPlanInputs())
    const cache = new PlanInputCache(fetch)
    const first = await paintedStroke(stroke(FIRST), undefined)
    cache.add({ ...emptyPlanInputs(), paintings: { [FIRST]: [first] } })

    void cache.addStroke(FIRST, stroke(SECOND))
    void cache.addStroke(SECOND, stroke(THIRD))
    const painting = await cache.painting(THIRD)

    const second = await paintedStroke(stroke(SECOND), first)
    expect(painting).toEqual([
      first,
      second,
      await paintedStroke(stroke(THIRD), second),
    ])
    expect(asked).toEqual([])
  })

  it('asks the server for a painting it could not add a stroke to', async () => {
    const first = await paintedStroke(stroke(FIRST), undefined)
    const second = await paintedStroke(stroke(SECOND), first)
    const known = {
      ...emptyPlanInputs(),
      paintings: { [SECOND]: [first, second] },
    }
    const { asked, fetch } = server(known)
    const cache = new PlanInputCache(fetch)

    await cache.addStroke(FIRST, stroke(SECOND))

    expect(await cache.painting(SECOND)).toEqual([first, second])
    expect(asked).toEqual([
      { kind: 'painting', head: FIRST },
      { kind: 'painting', head: SECOND },
    ])
  })

  it('adds no stroke, and does not fail, when the painting before it cannot be read', async () => {
    const cache = new PlanInputCache(async () => {
      throw new Error('offline')
    })

    await expect(
      cache.addStroke(FIRST, stroke(SECOND)),
    ).resolves.toBeUndefined()
    await expect(cache.painting(SECOND)).rejects.toThrow('offline')
  })
})

describe('browserLookups', () => {
  it('names each image by its preview copy, with its content hash and size', async () => {
    const cache = new PlanInputCache(server(emptyPlanInputs()).fetch)
    cache.add({
      ...emptyPlanInputs(),
      images: { 'src-1': IMAGE, gone: null },
      aiResults: { [KEY]: true },
    })
    const lookups = browserLookups(cache)

    expect(await lookups.source('src-1')).toEqual({
      ...IMAGE,
      path: sourcePreviewCopyUrl('src-1'),
    })
    expect(await lookups.source('gone')).toBeUndefined()
    expect(await lookups.aiResultPath(KEY)).toBe(resultPreviewCopyUrl(KEY))
  })

  it('plans the picture of a document a layer uses from the pipeline it holds', async () => {
    const blur = createSharpStep('blur', { sigma: 1 })
    const pipeline = { ...createPipeline(canvasOfSize(10, 10)), steps: [blur] }
    const cache = new PlanInputCache(server(emptyPlanInputs()).fetch)
    cache.add({ ...emptyPlanInputs(), documents: { 'doc-2': pipeline } })

    expect(
      await browserLookups(cache).used({
        kind: 'document',
        documentId: 'doc-2',
      }),
    ).toEqual({ canvas: pipeline.canvas, steps: [blur] })
  })
})
