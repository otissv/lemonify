import { beforeEach, describe, expect, it } from 'vitest'

import type { DocumentView } from '@/features/documents/document'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createEmbeddedDocumentStep,
  findStep,
} from '@/features/pipeline/pipeline'
import type { BrushStroke } from '@/features/painting/stroke'
import { pipelineOf } from '@/test/pipelines'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { LimitError, NotFoundError, ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { DocumentService } from './document-service'
import { brushStroke } from '@/test/strokes'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }

let store: MemoryStore
let documents: MemoryDocumentDao

function strokeId(n: number): string {
  return `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`
}

function stroke(n: number, points = 40): BrushStroke {
  return {
    id: strokeId(n),
    tool: 'paint',
    colour: '#336699',
    brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: Array.from(
      { length: points },
      (_, index): [number, number, number] => [index, n, 1],
    ),
    clip: [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ],
  }
}

function serviceWith(strokeByteLimit: number): DocumentService {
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
    strokeByteLimit,
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
}

let service: DocumentService
let layer: PixelLayerStep

async function blank(): Promise<DocumentView> {
  const view = await service.createBlank(
    ANN,
    { width: 100, height: 100, background: 'transparent' },
    'Paint',
  )
  return service.change(ANN, view.id, 0, {
    type: 'add-step',
    step: layer,
    index: 0,
  })
}

function paint(n: number, stepId = layer.id): DocumentChange {
  return { type: 'add-stroke', stepId, stroke: stroke(n) }
}

function paintingOf(view: DocumentView, stepId = layer.id): unknown {
  const found = findStep(view.pipeline, stepId)?.step
  return found?.kind === 'pixel-layer' ? found.painting : undefined
}

beforeEach(() => {
  store = new MemoryStore()
  documents = new MemoryDocumentDao(store)
  service = serviceWith(Number.MAX_SAFE_INTEGER)
  layer = createPixelLayerStep()
})

describe('painting a document', () => {
  it('stores each stroke beside the document, simplified, after the one before it', async () => {
    const view = await blank()
    const once = await service.change(ANN, view.id, 1, paint(1))
    const twice = await service.change(ANN, view.id, 2, paint(2))

    expect(paintingOf(once)).toEqual({ head: strokeId(1), count: 1 })
    expect(paintingOf(twice)).toEqual({ head: strokeId(2), count: 2 })
    const chain = await documents.strokeChain(view.id, strokeId(2))
    expect(
      chain.map((each) => [each.id, each.parentId, each.position]),
    ).toEqual([
      [strokeId(1), null, 1],
      [strokeId(2), strokeId(1), 2],
    ])
    expect(brushStroke(chain[0]?.stroke).points).toEqual([
      [0, 1, 1],
      [39, 1, 1],
    ])
  })

  it('records only the painting a stroke makes in the Edit history', async () => {
    const view = await blank()
    await service.change(ANN, view.id, 1, paint(1))

    const entry = await documents.findEntry(view.id, 1)

    expect(entry?.patch).toEqual({
      forward: {
        type: 'set-painting',
        stepId: layer.id,
        painting: { head: strokeId(1), count: 1 },
      },
      inverse: { type: 'set-painting', stepId: layer.id, painting: null },
    })
  })

  it('undoes and redoes a stroke, keeping it stored while redo can bring it back', async () => {
    const view = await blank()
    await service.change(ANN, view.id, 1, paint(1))

    const undone = await service.undo(ANN, view.id, 2)
    expect(paintingOf(undone)).toBeUndefined()
    expect(await documents.strokeChain(view.id, strokeId(1))).toHaveLength(1)

    const redone = await service.redo(ANN, view.id, 3)
    expect(paintingOf(redone)).toEqual({ head: strokeId(1), count: 1 })
  })

  it('drops an undone stroke once a new one takes its place', async () => {
    const view = await blank()
    await service.change(ANN, view.id, 1, paint(1))
    await service.undo(ANN, view.id, 2)
    await service.change(ANN, view.id, 3, paint(2))

    expect(await documents.strokeChain(view.id, strokeId(1))).toEqual([])
    expect(await documents.strokeChain(view.id, strokeId(2))).toHaveLength(1)
  })

  it('clears the painting as one change, and undo gives it back whole', async () => {
    const view = await blank()
    await service.change(ANN, view.id, 1, paint(1))
    await service.change(ANN, view.id, 2, paint(2))

    const cleared = await service.change(ANN, view.id, 3, {
      type: 'clear-painting',
      stepId: layer.id,
    })
    expect(paintingOf(cleared)).toBeUndefined()

    const back = await service.undo(ANN, view.id, 4)
    expect(paintingOf(back)).toEqual({ head: strokeId(2), count: 2 })
    expect(await documents.strokeChain(view.id, strokeId(2))).toHaveLength(2)
  })

  it('refuses a stroke whose id is already painted in the document', async () => {
    const view = await blank()
    await service.change(ANN, view.id, 1, paint(1))

    await expect(service.change(ANN, view.id, 2, paint(1))).rejects.toThrow(
      new ValidationError('That stroke is already painted.'),
    )
  })

  it('refuses a painting that names a stroke the owner does not have', async () => {
    const view = await blank()

    await expect(
      service.change(ANN, view.id, 1, {
        type: 'set-painting',
        stepId: layer.id,
        painting: { head: strokeId(9), count: 1 },
      }),
    ).rejects.toThrow(
      new ValidationError('That painting is no longer available.'),
    )
  })

  it('refuses a stroke that takes the owner past their limit, naming the limit, and saves nothing', async () => {
    service = serviceWith(1000)
    const view = await blank()
    await service.change(ANN, view.id, 1, paint(1))

    const refused = service.change(ANN, view.id, 2, {
      type: 'add-stroke',
      stepId: layer.id,
      stroke: {
        ...stroke(2),
        points: Array.from(
          { length: 400 },
          (_, index): [number, number, number] => [
            index,
            Math.sin(index) * 50,
            1,
          ],
        ),
      },
    })

    await expect(refused).rejects.toThrow(LimitError)
    await expect(refused).rejects.toThrow(/1,000 bytes/)
    expect((await service.get(ANN, view.id)).revision).toBe(2)
    expect(await documents.strokeChain(view.id, strokeId(2))).toEqual([])
  })

  it("copies a painting brought in from another of the owner's documents, so each document keeps its own", async () => {
    const from = await blank()
    await service.change(ANN, from.id, 1, paint(1))
    await service.change(ANN, from.id, 2, paint(2))
    const painted = { ...layer, painting: { head: strokeId(2), count: 2 } }
    const into = await service.createBlank(
      ANN,
      { width: 10, height: 10, background: 'transparent' },
      'Copy',
    )

    await service.change(ANN, into.id, 0, {
      type: 'add-step',
      step: createEmbeddedDocumentStep([
        { ...painted, id: createPixelLayerStep().id },
      ]),
      index: 0,
    })
    await service.delete(ANN, from.id)

    expect(await documents.strokeChain(into.id, strokeId(2))).toHaveLength(2)
  })

  it("makes a document from a pipeline whose painting is in another of the owner's documents", async () => {
    const from = await blank()
    await service.change(ANN, from.id, 1, paint(1))

    const made = await service.createFromPipeline(
      ANN,
      'Made',
      pipelineOf({ ...layer, painting: { head: strokeId(1), count: 1 } }),
    )

    expect(await documents.strokeChain(made.id, strokeId(1))).toHaveLength(1)
  })

  it("never copies another User's painting", async () => {
    const from = await blank()
    await service.change(ANN, from.id, 1, paint(1))

    await expect(
      service.createFromPipeline(
        BEA,
        'Taken',
        pipelineOf({ ...layer, painting: { head: strokeId(1), count: 1 } }),
      ),
    ).rejects.toThrow(
      new ValidationError('That painting is no longer available.'),
    )
  })

  it('deletes the strokes with the document', async () => {
    const view = await blank()
    await service.change(ANN, view.id, 1, paint(1))

    await service.delete(ANN, view.id)

    expect(await documents.strokeBytes('ann')).toBe(0)
    await expect(service.get(ANN, view.id)).rejects.toThrow(NotFoundError)
  })
})
