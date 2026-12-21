// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { beforeEach, describe, expect, it } from 'vitest'

import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { createMaskLayerStep } from '@/features/pipeline/pipeline'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { DocumentService } from './document-service'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }

let sources: MemorySourceDao
let documentDao: MemoryDocumentDao
let documents: DocumentService
let published: RecordingPublisher

async function imageOf(ownerId: string): Promise<string> {
  const id = randomUUID()
  await sources.insert({
    id,
    ownerId,
    contentHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
    fileName: 'mask.png',
    mediaType: 'image/png',
    bytes: 10,
    width: 4,
    height: 4,
    createdAt: '2026-12-06T00:00:00.000Z',
  })
  return id
}

function imageMask(sourceId: string): Mask {
  return {
    density: 100,
    steps: [
      {
        op: 'image',
        mode: 'add',
        strength: 100,
        image: {
          sourceId,
          channel: 'alpha',
          fit: 'inside',
          anchor: 'centre',
          x: 0,
          y: 0,
          scale: 100,
          rotation: 0,
        },
      },
    ],
  }
}

beforeEach(() => {
  const store = new MemoryStore()
  sources = new MemorySourceDao(store)
  documentDao = new MemoryDocumentDao(store)
  published = new RecordingPublisher()
  documents = new DocumentService({
    luts: new MemoryLutDao(store),
    documents: documentDao,
    sources,
    clock: new FixedClock(),
    ids: new SequenceIds('doc'),
    cleanup: { onDocumentDeleted: async () => {} },
    changes: published,
    usedItems: new UsedItems({
      documents: documentDao,
      workflows: new MemoryWorkflowDao(store),
    }),
    strokeByteLimit: Number.MAX_SAFE_INTEGER,
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
})

describe('mask layers in a document (masks section 2)', () => {
  it("uses the owner's own library images and tells open tabs", async () => {
    const view = await documents.createBlank(
      ANN,
      { width: 10, height: 10, background: 'transparent' },
      'Masks',
    )
    const image = await imageOf(ANN.userId)
    published.clear()

    const added = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step: createMaskLayerStep(imageMask(image)),
      index: 0,
    })

    expect(added.pipeline.steps[0]).toMatchObject({ kind: 'mask-layer' })
    expect(published.eventsFor(ANN.userId).length).toBeGreaterThan(0)
  })

  it("refuses another person's image in a mask, whether added or set, and changes nothing", async () => {
    const view = await documents.createBlank(
      ANN,
      { width: 10, height: 10, background: 'transparent' },
      'Masks',
    )
    const beas = await imageOf(BEA.userId)
    const step = createMaskLayerStep({ density: 100, steps: [] })
    const added = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step,
      index: 0,
    })

    await expect(
      documents.change(ANN, view.id, added.revision, {
        type: 'add-step',
        step: createMaskLayerStep(imageMask(beas)),
        index: 0,
      }),
    ).rejects.toThrow('An image used by this step does not exist.')
    await expect(
      documents.change(ANN, view.id, added.revision, {
        type: 'set-mask',
        stepId: step.id,
        mask: asStepMask(imageMask(beas)),
      }),
    ).rejects.toThrow('An image used by this step does not exist.')
    expect((await documents.get(ANN, view.id)).revision).toBe(added.revision)
  })
})

describe('no Apply mask on a document (masks decision 23)', () => {
  it('refuses an apply-mask change, and changes nothing', async () => {
    const view = await documents.createBlank(
      ANN,
      { width: 10, height: 10, background: 'transparent' },
      'Apply',
    )
    const layer = {
      ...createPixelLayerStep(await imageOf(ANN.userId)),
      mask: asStepMask(imageMask(await imageOf(ANN.userId))),
    }
    const added = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step: layer,
      index: 0,
    })

    await expect(
      documents.change(ANN, view.id, added.revision, {
        type: 'apply-mask',
        stepId: layer.id,
        strokeId: randomUUID(),
      } as never),
    ).rejects.toThrow()
    expect((await documents.get(ANN, view.id)).revision).toBe(added.revision)
  })
})
