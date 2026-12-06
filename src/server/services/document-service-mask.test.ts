// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { beforeEach, describe, expect, it } from 'vitest'

import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { createMaskLayerStep } from '@/features/pipeline/pipeline'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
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

describe('Apply mask on a document (masks decisions 13 and 15)', () => {
  it("makes a layer's mask permanent with a stored clear stroke, keeps its image from deletion, and undo and redo take it back and forth", async () => {
    const view = await documents.createBlank(
      ANN,
      { width: 10, height: 10, background: 'transparent' },
      'Apply',
    )
    const layerImage = await imageOf(ANN.userId)
    const maskImage = await imageOf(ANN.userId)
    const layer = {
      ...createPixelLayerStep(layerImage),
      mask: asStepMask(imageMask(maskImage)),
    }
    const added = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step: layer,
      index: 0,
    })
    const strokeId = randomUUID()

    const applied = await documents.change(ANN, view.id, added.revision, {
      type: 'apply-mask',
      stepId: layer.id,
      strokeId,
    })

    expect(applied.pipeline.steps[0]).not.toHaveProperty('mask')
    expect(applied.pipeline.steps[0]).toMatchObject({
      painting: { head: strokeId, count: 1, sources: [maskImage] },
    })
    expect(
      (await documentDao.findStroke(view.id, strokeId))?.stroke,
    ).toMatchObject({
      tool: 'clear',
      mask: { mask: imageMask(maskImage), canvas: { width: 10, height: 10 } },
    })
    await expect(sources.delete(maskImage)).rejects.toThrow()

    const undone = await documents.undo(ANN, view.id, applied.revision)
    expect(undone.pipeline.steps[0]).toMatchObject({
      mask: asStepMask(imageMask(maskImage)),
    })
    expect(undone.pipeline.steps[0]).not.toHaveProperty('painting')
    const redone = await documents.redo(ANN, view.id, undone.revision)
    expect(redone.pipeline.steps[0]).toMatchObject({
      painting: { head: strokeId },
    })
  })

  it('refuses a layer with no mask, and changes nothing', async () => {
    const view = await documents.createBlank(
      ANN,
      { width: 10, height: 10, background: 'transparent' },
      'Apply',
    )
    const layer = createPixelLayerStep(await imageOf(ANN.userId))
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
      }),
    ).rejects.toThrow('That layer has no mask to apply.')
    expect((await documents.get(ANN, view.id)).revision).toBe(added.revision)
  })
})
