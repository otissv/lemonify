import { describe, expect, it } from 'vitest'

import type { HistoryPatch } from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { Painting } from '@/features/painting/painting'
import type { Stroke } from '@/features/painting/stroke'
import { pipelineOf } from '@/test/pipelines'
import { StrokeQuotaError } from '../document-dao.ts'
import type { DocumentDao, RecordedChange } from '../document-dao.ts'
import { storedStroke } from '../../painting/stroke-records.ts'
import type { StrokeRecord } from '../../painting/stroke-records.ts'
import { documentRecord } from './library-dao.contract.ts'

export interface StrokesHarness {
  documents: DocumentDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const LAYER = createPixelLayerStep()
const NO_LIMIT = Number.MAX_SAFE_INTEGER
const T1 = '2026-01-01T00:00:01.000Z'

function id(n: number): string {
  return `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`
}

function stroke(n: number): Stroke {
  return {
    id: id(n),
    tool: 'paint',
    colour: '#123456',
    brush: { size: 8, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [n, n, 1],
      [n + 5, n + 1, 0.5],
    ],
    clip: [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ],
  }
}

/** Strokes `from` to `to` painted one after another on the same layer, after `parent`. */
function chain(
  from: number,
  to: number,
  parent: StrokeRecord | null = null,
): StrokeRecord[] {
  const records: StrokeRecord[] = []
  let previous = parent
  for (let n = from; n <= to; n += 1) {
    const next = storedStroke(stroke(n), previous)
    records.push(next)
    previous = next
  }
  return records
}

function paintedPipeline(painting: Painting | undefined) {
  return pipelineOf(painting === undefined ? LAYER : { ...LAYER, painting })
}

function paintingPatch(
  before: Painting | null,
  after: Painting | null,
): HistoryPatch {
  return {
    forward: { type: 'set-painting', stepId: LAYER.id, painting: after },
    inverse: { type: 'set-painting', stepId: LAYER.id, painting: before },
  }
}

function headOf(records: ReadonlyArray<StrokeRecord>): Painting {
  const last = records.at(-1)
  if (last === undefined) throw new Error('No strokes.')
  return { head: last.id, count: last.position }
}

function change(
  revision: number,
  records: StrokeRecord[],
  painting: Painting | null,
  before: Painting | null,
  overrides: Partial<RecordedChange> = {},
): RecordedChange {
  return {
    id: 'doc-1',
    expectedRevision: revision,
    pipeline: paintedPipeline(painting ?? undefined),
    operandSourceIds: [],
    patch: paintingPatch(before, painting),
    maxEntries: 100,
    now: T1,
    painted: { strokes: records, byteLimit: NO_LIMIT },
    ...overrides,
  }
}

/** What every DocumentDao does with the strokes painted on a document's pixel layers. */
export function documentStrokesContract(
  name: string,
  create: () => Promise<StrokesHarness>,
): void {
  async function withDocument(
    test: (harness: StrokesHarness) => Promise<void>,
  ): Promise<void> {
    const harness = await create()
    try {
      await harness.seedUser('ann')
      await harness.documents.insert(
        documentRecord({ pipeline: paintedPipeline(undefined) }),
        [],
      )
      await test(harness)
    } finally {
      await harness.close()
    }
  }

  describe(`document strokes (${name})`, () => {
    it('stores the strokes of a change with it, and gives the chain back in the order it was painted', async () => {
      await withDocument(async ({ documents }) => {
        const strokes = chain(1, 3)
        await documents.applyChange(change(0, strokes, headOf(strokes), null))

        const stored = await documents.strokeChain('doc-1', id(3))

        expect(stored).toEqual(strokes)
        expect(await documents.strokeChain('doc-1', id(2))).toEqual(
          strokes.slice(0, 2),
        )
        expect(await documents.strokeChain('doc-1', id(99))).toEqual([])
        expect(await documents.findStroke('doc-1', id(2))).toEqual(strokes[1])
        expect(await documents.findStroke('doc-1', id(99))).toBeNull()
      })
    })

    it("finds a chain in any of the owner's documents, and never in another owner's", async () => {
      await withDocument(async ({ documents, seedUser }) => {
        const strokes = chain(1, 2)
        await documents.applyChange(change(0, strokes, headOf(strokes), null))
        await seedUser('bea')

        expect(await documents.ownedStrokeChain('ann', id(2))).toEqual(strokes)
        expect(await documents.ownedStrokeChain('bea', id(2))).toEqual([])
      })
    })

    it('stores a stroke sent again once, leaving the first as it was', async () => {
      await withDocument(async ({ documents }) => {
        const [first] = chain(1, 1)
        if (first === undefined) throw new Error('No stroke.')
        await documents.applyChange(change(0, [first], headOf([first]), null))
        await documents.applyChange(
          change(1, [first], { head: first.id, count: 1 }, null, {
            pipeline: paintedPipeline({ head: first.id, count: 1 }),
          }),
        )

        expect(await documents.strokeChain('doc-1', first.id)).toEqual([first])
      })
    })

    it('drops strokes that neither the pipeline nor the Edit history reaches any more', async () => {
      await withDocument(async ({ documents }) => {
        const kept = chain(1, 2)
        await documents.applyChange(change(0, kept, headOf(kept), null))
        await documents.moveCursor({
          id: 'doc-1',
          expectedRevision: 1,
          pipeline: paintedPipeline(undefined),
          operandSourceIds: [],
          cursor: 0,
          now: T1,
        })
        const replacement = chain(7, 7)
        await documents.applyChange(
          change(2, replacement, headOf(replacement), null),
        )

        expect(await documents.strokeChain('doc-1', id(2))).toEqual([])
        expect(await documents.strokeChain('doc-1', id(7))).toEqual(replacement)
      })
    })

    it('keeps strokes an undo can still bring back', async () => {
      await withDocument(async ({ documents }) => {
        const strokes = chain(1, 2)
        await documents.applyChange(change(0, strokes, headOf(strokes), null))
        await documents.applyChange(
          change(1, [], null, headOf(strokes), {
            pipeline: paintedPipeline(undefined),
          }),
        )

        expect(await documents.strokeChain('doc-1', id(2))).toEqual(strokes)
      })
    })

    it('refuses a change that takes the owner past their limit, keeping the document as it was', async () => {
      await withDocument(async ({ documents }) => {
        const strokes = chain(1, 3)
        const limit = (strokes[0]?.bytes ?? 0) + (strokes[1]?.bytes ?? 0)

        await expect(
          documents.applyChange(
            change(0, strokes, headOf(strokes), null, {
              painted: { strokes, byteLimit: limit },
            }),
          ),
        ).rejects.toThrow(StrokeQuotaError)

        expect((await documents.findById('doc-1'))?.revision).toBe(0)
        expect(await documents.strokeChain('doc-1', id(1))).toEqual([])
        expect(await documents.strokeBytes('ann')).toBe(0)
      })
    })

    it('counts the bytes of every stroke the owner keeps', async () => {
      await withDocument(async ({ documents }) => {
        const strokes = chain(1, 2)
        await documents.applyChange(change(0, strokes, headOf(strokes), null))

        expect(await documents.strokeBytes('ann')).toBe(
          strokes.reduce((total, each) => total + each.bytes, 0),
        )
      })
    })

    it('stores the strokes a new document comes with, and deletes them with it', async () => {
      const harness = await create()
      try {
        await harness.seedUser('ann')
        const strokes = chain(1, 2)
        await harness.documents.insert(
          documentRecord({ pipeline: paintedPipeline(headOf(strokes)) }),
          [],
          { strokes, byteLimit: NO_LIMIT },
        )
        expect(await harness.documents.strokeChain('doc-1', id(2))).toEqual(
          strokes,
        )

        await harness.documents.delete('doc-1')

        expect(await harness.documents.ownedStrokeChain('ann', id(2))).toEqual(
          [],
        )
        expect(await harness.documents.strokeBytes('ann')).toBe(0)
      } finally {
        await harness.close()
      }
    })
  })
}
