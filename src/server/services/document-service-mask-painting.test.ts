import { beforeEach, describe, expect, it } from 'vitest'

import type { DocumentView } from '@/features/documents/document'
import { REVEAL_ALL } from '@/features/masks/mask'
import type { BrushStroke } from '@/features/painting/stroke'
import { createMaskLayerStep, findStep } from '@/features/pipeline/pipeline'
import type { MaskLayerStep } from '@/features/pipeline/pipeline'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'
import { ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { DocumentService } from './document-service'
import { UsedItems } from './used-items'

const ANN = { userId: 'ann', name: 'Ann' }

let store: MemoryStore
let documents: MemoryDocumentDao
let service: DocumentService
let maskLayer: MaskLayerStep

function strokeId(n: number): string {
  return `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`
}

function grey(n: number, colour = '#000000'): BrushStroke {
  return {
    id: strokeId(n),
    tool: 'paint',
    colour,
    brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [10, n, 1],
      [60, n, 1],
    ],
    clip: [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ],
  }
}

async function blank(): Promise<DocumentView> {
  const view = await service.createBlank(
    ANN,
    { width: 100, height: 100, background: 'transparent' },
    'Mask',
  )
  return service.change(ANN, view.id, 0, {
    type: 'add-step',
    step: maskLayer,
    index: 0,
  })
}

function maskOfView(view: DocumentView): unknown {
  return findStep(view.pipeline, maskLayer.id)?.step.mask
}

beforeEach(() => {
  store = new MemoryStore()
  documents = new MemoryDocumentDao(store)
  service = new DocumentService({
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
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
  maskLayer = createMaskLayerStep(REVEAL_ALL)
})

describe("painting a mask's stroke log (masks decision 6)", () => {
  it("stores each stroke beside the document after the one before it, with no limit but the owner's, and undo takes one back", async () => {
    const view = await blank()
    const once = await service.change(ANN, view.id, 1, {
      type: 'add-mask-stroke',
      stepId: maskLayer.id,
      stroke: grey(1),
    })
    const twice = await service.change(ANN, view.id, 2, {
      type: 'add-mask-stroke',
      stepId: maskLayer.id,
      stroke: grey(2, '#ffffff'),
    })

    expect(maskOfView(twice)).toMatchObject({
      steps: [{ op: 'invert' }, { op: 'painting' }],
      painting: { head: strokeId(2), count: 2 },
    })
    const chain = await documents.strokeChain(view.id, strokeId(2))
    expect(chain.map((each) => [each.id, each.parentId])).toEqual([
      [strokeId(1), null],
      [strokeId(2), strokeId(1)],
    ])
    const undone = await service.undo(ANN, view.id, 3)
    expect(maskOfView(undone)).toEqual(maskOfView(once))
  })

  it('refuses a stroke already painted, and a colour that is not a grey', async () => {
    const view = await blank()
    await service.change(ANN, view.id, 1, {
      type: 'add-mask-stroke',
      stepId: maskLayer.id,
      stroke: grey(1),
    })

    await expect(
      service.change(ANN, view.id, 2, {
        type: 'add-mask-stroke',
        stepId: maskLayer.id,
        stroke: grey(1),
      }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.change(ANN, view.id, 2, {
        type: 'add-mask-stroke',
        stepId: maskLayer.id,
        stroke: grey(3, '#ff0000'),
      }),
    ).rejects.toThrow('A mask is painted in greys only.')
  })
})
