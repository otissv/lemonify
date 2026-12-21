import { describe, expect, it } from 'vitest'

import type { HistoryPatch } from '@/features/pipeline/document-change'
import {
  createPortraitFocusStep,
  type PortraitDepth,
} from '@/features/portrait-focus/portrait-focus'
import { pipelineOf } from '@/test/pipelines'
import { DepthQuotaError } from '../document-dao.ts'
import type { DocumentDao, RecordedChange } from '../document-dao.ts'
import { storedDepth } from '../../portrait/depth-records.ts'
import type { DepthRecord } from '../../portrait/depth-records.ts'
import { documentRecord } from './library-dao.contract.ts'

export interface DepthsHarness {
  documents: DocumentDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const STEP = createPortraitFocusStep()
const NO_LIMIT = Number.MAX_SAFE_INTEGER
const T1 = '2026-01-01T00:00:01.000Z'
const FROM = 'f'.repeat(64)

function depthOf(grey: number): DepthRecord {
  return storedDepth(new Uint8Array([137, 80, 78, 71, grey, grey, grey]))
}

function named(record: DepthRecord): PortraitDepth {
  return { digest: record.digest, from: FROM }
}

function focusPipeline(depth: PortraitDepth | undefined) {
  return pipelineOf(depth === undefined ? STEP : { ...STEP, depth })
}

function depthPatch(
  before: PortraitDepth | null,
  after: PortraitDepth | null,
): HistoryPatch {
  return {
    forward: { type: 'set-portrait-depth', stepId: STEP.id, depth: after },
    inverse: { type: 'set-portrait-depth', stepId: STEP.id, depth: before },
  }
}

function change(
  revision: number,
  records: DepthRecord[],
  depth: PortraitDepth | null,
  before: PortraitDepth | null,
  overrides: Partial<RecordedChange> = {},
): RecordedChange {
  return {
    id: 'doc-1',
    expectedRevision: revision,
    pipeline: focusPipeline(depth ?? undefined),
    operandSourceIds: [],
    patch: depthPatch(before, depth),
    maxEntries: 100,
    now: T1,
    depths: { depths: records, byteLimit: NO_LIMIT },
    ...overrides,
  }
}

/** What every DocumentDao does with the depths of a document's Portrait focus steps (AI tools decision 40). */
export function documentDepthsContract(
  name: string,
  create: () => Promise<DepthsHarness>,
): void {
  async function withDocument(
    test: (harness: DepthsHarness) => Promise<void>,
  ): Promise<void> {
    const harness = await create()
    try {
      await harness.seedUser('ann')
      await harness.documents.insert(
        documentRecord({ pipeline: focusPipeline(undefined) }),
        [],
      )
      await test(harness)
    } finally {
      await harness.close()
    }
  }

  describe(`portrait depths (${name})`, () => {
    it('stores the depth of a change with it, found by the document and by its owner only', async () => {
      await withDocument(async ({ documents, seedUser }) => {
        const depth = depthOf(1)
        await documents.applyChange(change(0, [depth], named(depth), null))
        await seedUser('bea')

        expect(await documents.findDepth('doc-1', depth.digest)).toEqual(
          depth.png,
        )
        expect(await documents.ownedDepth('ann', depth.digest)).toEqual(
          depth.png,
        )
        expect(await documents.ownedDepth('bea', depth.digest)).toBeNull()
        expect(await documents.ownsDepth('ann', depth.digest)).toBe(true)
        expect(await documents.ownsDepth('bea', depth.digest)).toBe(false)
        expect(await documents.findDepth('doc-1', 'a'.repeat(64))).toBeNull()
        expect(await documents.depthBytes('ann')).toBe(depth.png.byteLength)
      })
    })

    it('stores a depth sent again once', async () => {
      await withDocument(async ({ documents }) => {
        const depth = depthOf(1)
        await documents.applyChange(change(0, [depth], named(depth), null))
        await documents.applyChange(
          change(1, [depth], named(depth), named(depth)),
        )

        expect(await documents.depthBytes('ann')).toBe(depth.png.byteLength)
      })
    })

    it('keeps a depth an undo can still bring back', async () => {
      await withDocument(async ({ documents }) => {
        const first = depthOf(1)
        const second = depthOf(2)
        await documents.applyChange(change(0, [first], named(first), null))
        await documents.applyChange(
          change(1, [second], named(second), named(first)),
        )

        expect(await documents.findDepth('doc-1', first.digest)).toEqual(
          first.png,
        )
      })
    })

    it('drops a depth that neither the pipeline nor the Edit history names any more', async () => {
      await withDocument(async ({ documents }) => {
        const first = depthOf(1)
        const second = depthOf(2)
        await documents.applyChange(change(0, [first], named(first), null))
        await documents.applyChange(
          change(1, [second], named(second), named(first), { maxEntries: 0 }),
        )

        expect(await documents.findDepth('doc-1', first.digest)).toBeNull()
        expect(await documents.findDepth('doc-1', second.digest)).toEqual(
          second.png,
        )
      })
    })

    it('refuses a change that takes the owner past their limit, keeping the document as it was', async () => {
      await withDocument(async ({ documents }) => {
        const depth = depthOf(1)
        await expect(
          documents.applyChange(
            change(0, [depth], named(depth), null, {
              depths: { depths: [depth], byteLimit: depth.png.byteLength - 1 },
            }),
          ),
        ).rejects.toThrow(DepthQuotaError)

        expect((await documents.findById('doc-1'))?.revision).toBe(0)
        expect(await documents.findDepth('doc-1', depth.digest)).toBeNull()
        expect(await documents.depthBytes('ann')).toBe(0)
      })
    })

    it('stores the depths a new document comes with, and deletes them with it', async () => {
      const harness = await create()
      try {
        await harness.seedUser('ann')
        const depth = depthOf(3)
        await harness.documents.insert(
          documentRecord({ pipeline: focusPipeline(named(depth)) }),
          [],
          undefined,
          { depths: [depth], byteLimit: NO_LIMIT },
        )
        expect(
          await harness.documents.findDepth('doc-1', depth.digest),
        ).toEqual(depth.png)

        await harness.documents.delete('doc-1')

        expect(
          await harness.documents.ownedDepth('ann', depth.digest),
        ).toBeNull()
        expect(await harness.documents.depthBytes('ann')).toBe(0)
      } finally {
        await harness.close()
      }
    })
  })
}
