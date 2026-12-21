import { beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import {
  MAX_GROUP_STEPS,
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { NotFoundError, ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { DocumentService } from './document-service'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }

let sourceDao: MemorySourceDao
let documentDao: MemoryDocumentDao
let service: DocumentService

/** Whether a Document links the Source, so the database would refuse to delete it. */
async function isLinked(sourceId: string): Promise<boolean> {
  return (await documentDao.listBySource(sourceId)).length > 0
}

async function addSource(id: string, ownerId = 'ann'): Promise<void> {
  await sourceDao.insert({
    id,
    ownerId,
    contentHash: `hash-${id}`,
    fileName: `${id}.png`,
    mediaType: 'image/png',
    bytes: 10,
    width: 4,
    height: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
  })
}

beforeEach(async () => {
  const store = new MemoryStore()
  sourceDao = new MemorySourceDao(store)
  documentDao = new MemoryDocumentDao(store)
  service = new DocumentService({
    luts: new MemoryLutDao(store),
    documents: documentDao,
    sources: sourceDao,
    clock: new FixedClock(),
    ids: new SequenceIds('doc'),
    cleanup: { onDocumentDeleted: async () => undefined },
    changes: new RecordingPublisher(),
    usedItems: new UsedItems({
      documents: new MemoryDocumentDao(store),
      workflows: new MemoryWorkflowDao(store),
    }),
    strokeByteLimit: Number.MAX_SAFE_INTEGER,
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
  await addSource('src-1')
  await addSource('src-2')
  await addSource('src-bea', 'bea')
})

describe('groups through the document service', () => {
  it('groups steps, and undo and redo restore the group whole', async () => {
    const blur = createSharpStep('blur')
    const flip = createSharpStep('flip')
    const created = await service.create(ANN, 'src-1')
    await service.change(ANN, created.id, 0, {
      type: 'add-step',
      step: blur,
      index: 1,
    })
    await service.change(ANN, created.id, 1, {
      type: 'add-step',
      step: flip,
      index: 2,
    })
    const group = {
      ...createEmbeddedDocumentStep([blur, flip], 'Look'),
      opacity: 70,
    }

    const grouped = await service.change(ANN, created.id, 2, {
      type: 'group-steps',
      group,
    })
    expect(grouped.pipeline.steps).toHaveLength(2)
    expect(grouped.pipeline.steps[1]).toMatchObject({
      kind: 'embedded-document',
      name: 'Look',
      opacity: 70,
    })

    const undone = await service.undo(ANN, created.id, grouped.revision)
    expect(undone.pipeline.steps.map(({ id }) => id)).toEqual([
      created.pipeline.steps[0]?.id,
      blur.id,
      flip.id,
    ])
    const redone = await service.redo(ANN, created.id, undone.revision)
    expect(redone.pipeline.steps[1]).toMatchObject({ id: group.id })
  })

  it('links the images of layers inside a group, and refuses one the User does not own', async () => {
    const created = await service.create(ANN, 'src-1')
    const own = createGroupStep([createPixelLayerStep('src-2')])
    const changed = await service.change(ANN, created.id, 0, {
      type: 'add-step',
      step: own,
      index: 1,
    })
    expect(await isLinked('src-2')).toBe(true)

    const stolen = createGroupStep([createPixelLayerStep('src-bea')])
    await expect(
      service.change(ANN, created.id, changed.revision, {
        type: 'add-step',
        step: stolen,
        index: 2,
      }),
    ).rejects.toThrow(NotFoundError)
  })

  it('refuses another image set into a layer inside a group that is not the User’s', async () => {
    const layer = createPixelLayerStep('src-2')
    const created = await service.create(ANN, 'src-1')
    const first = await service.change(ANN, created.id, 0, {
      type: 'add-step',
      step: createGroupStep([layer]),
      index: 1,
    })

    await expect(
      service.change(ANN, created.id, first.revision, {
        type: 'set-image',
        stepId: layer.id,
        sourceId: 'src-bea',
      }),
    ).rejects.toThrow(NotFoundError)
  })

  it('keeps another User out of the document’s groups', async () => {
    const created = await service.create(ANN, 'src-1')
    await expect(
      service.change(BEA, created.id, 0, {
        type: 'add-step',
        step: createGroupStep([]),
        index: 1,
      }),
    ).rejects.toThrow(NotFoundError)
  })

  it('refuses a group that holds too many steps, and a group inside a group', async () => {
    const created = await service.create(ANN, 'src-1')
    const many = Array.from({ length: MAX_GROUP_STEPS + 1 }, () =>
      createSharpStep('flip'),
    )
    await expect(
      service.change(ANN, created.id, 0, {
        type: 'add-step',
        step: createGroupStep(many),
        index: 1,
      }),
    ).rejects.toThrow()

    const outer = createGroupStep([])
    const first = await service.change(ANN, created.id, 0, {
      type: 'add-step',
      step: outer,
      index: 1,
    })
    await expect(
      service.change(ANN, created.id, first.revision, {
        type: 'add-step',
        step: createEmbeddedDocumentStep([]),
        index: 0,
        parentId: outer.id,
      }),
    ).rejects.toThrow(ValidationError)
  })

  it('refuses a step whose id is already used inside a group', async () => {
    const blur = createSharpStep('blur')
    const created = await service.create(ANN, 'src-1')
    const first = await service.change(ANN, created.id, 0, {
      type: 'add-step',
      step: createGroupStep([blur]),
      index: 1,
    })

    await expect(
      service.change(ANN, created.id, first.revision, {
        type: 'add-step',
        step: blur,
        index: 1,
      }),
    ).rejects.toThrow(ValidationError)
  })

  it('makes a group an embedded document layer and places it, with undo', async () => {
    const group = createGroupStep([createSharpStep('flip')])
    const created = await service.create(ANN, 'src-1')
    const added = await service.change(ANN, created.id, 0, {
      type: 'add-step',
      step: group,
      index: 1,
    })
    const sub = await service.change(ANN, created.id, added.revision, {
      type: 'set-embedded',
      stepId: group.id,
      embedded: true,
    })
    const placed = await service.change(ANN, created.id, sub.revision, {
      type: 'set-layer',
      stepId: group.id,
      settings: { ...DEFAULT_LAYER_SETTINGS, opacity: 25 },
    })
    expect(placed.pipeline.steps[1]).toMatchObject({
      kind: 'embedded-document',
      opacity: 25,
    })

    const undone = await service.undo(ANN, created.id, placed.revision)
    expect(undone.pipeline.steps[1]).toMatchObject({ opacity: 100 })
    const plain = await service.undo(ANN, created.id, undone.revision)
    expect(plain.pipeline.steps[1]).toEqual(group)
  })
})
