import { beforeEach, describe, expect, it } from 'vitest'

import type { DocumentView } from '@/features/documents/document'
import { findStep } from '@/features/pipeline/pipeline'
import { createPortraitFocusStep } from '@/features/portrait-focus/portrait-focus'
import type { PortraitFocusStep } from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { LimitError, ValidationError } from '../errors'
import { storedDepth } from '../portrait/depth-records'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { DocumentService } from './document-service'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const FROM = 'f'.repeat(64)
const DEPTH = storedDepth(new Uint8Array([137, 80, 78, 71, 9, 9, 9]))

let store: MemoryStore
let documents: MemoryDocumentDao
let service: DocumentService
let focus: PortraitFocusStep

function serviceWith(depthByteLimit: number): DocumentService {
  return new DocumentService({
    luts: new MemoryLutDao(store),
    documents,
    sources: new MemorySourceDao(store),
    clock: new FixedClock(),
    ids: new SequenceIds('doc'),
    cleanup: { onDocumentDeleted: async () => {} },
    changes: new RecordingPublisher(),
    usedItems: new UsedItems({
      documents,
      workflows: new MemoryWorkflowDao(store),
    }),
    strokeByteLimit: Number.MAX_SAFE_INTEGER,
    depthByteLimit,
  })
}

async function withFocus(actor = ANN): Promise<DocumentView> {
  const view = await service.createBlank(
    actor,
    { width: 10, height: 10, background: 'transparent' },
    'Focus',
  )
  return service.change(actor, view.id, 0, {
    type: 'add-step',
    step: focus,
    index: 0,
  })
}

function setDepth(digest = DEPTH.digest) {
  return {
    type: 'set-portrait-depth' as const,
    stepId: focus.id,
    depth: { digest, from: FROM },
  }
}

beforeEach(() => {
  store = new MemoryStore()
  documents = new MemoryDocumentDao(store)
  service = serviceWith(Number.MAX_SAFE_INTEGER)
  focus = createPortraitFocusStep()
})

describe('the depth of a Portrait focus step, kept with its document (AI tools decision 40)', () => {
  it('is stored with the change that sets it, not in the library', async () => {
    const view = await withFocus()
    const changed = await service.change(
      ANN,
      view.id,
      view.revision,
      setDepth(),
      [DEPTH],
    )

    expect(findStep(changed.pipeline, focus.id)?.step).toMatchObject({
      depth: { digest: DEPTH.digest, from: FROM },
    })
    expect(await documents.findDepth(view.id, DEPTH.digest)).toEqual(DEPTH.png)
    expect(store.sources.size).toBe(0)
  })

  it("refuses a depth that is neither sent nor kept in any of the owner's documents", async () => {
    const view = await withFocus()
    await expect(
      service.change(ANN, view.id, view.revision, setDepth()),
    ).rejects.toThrow(ValidationError)
  })

  it("copies a depth from another of the owner's documents, never from someone else's", async () => {
    const first = await withFocus()
    await service.change(ANN, first.id, first.revision, setDepth(), [DEPTH])
    const copy = await service.createFromPipeline(
      ANN,
      'Copy',
      pipelineOf({ ...focus, depth: { digest: DEPTH.digest, from: FROM } }),
    )
    expect(await documents.findDepth(copy.id, DEPTH.digest)).toEqual(DEPTH.png)

    await expect(
      service.createFromPipeline(
        BEA,
        'Copy',
        pipelineOf({ ...focus, depth: { digest: DEPTH.digest, from: FROM } }),
      ),
    ).rejects.toThrow(ValidationError)
  })

  it('takes the depths a new document comes with, such as from a document file', async () => {
    const made = await service.createFromPipeline(
      ANN,
      'From a file',
      pipelineOf({ ...focus, depth: { digest: DEPTH.digest, from: FROM } }),
      [],
      [DEPTH],
    )
    expect(await documents.findDepth(made.id, DEPTH.digest)).toEqual(DEPTH.png)
  })

  it('says in plain words when the owner would keep more depth than allowed', async () => {
    service = serviceWith(DEPTH.png.byteLength - 1)
    const view = await withFocus()
    await expect(
      service.change(ANN, view.id, view.revision, setDepth(), [DEPTH]),
    ).rejects.toThrow(LimitError)
  })
})
