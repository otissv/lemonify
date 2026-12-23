// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { asStepMask, REVEAL_ALL } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import {
  quickMaskOf,
  quickMaskSelection,
  withQuickMaskStroke,
} from '@/features/masks/quick-mask'
import type { Selection } from '@/features/painting/selection'
import type { Stroke } from '@/features/painting/stroke'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { MemoryDocumentDao } from '../dao/memory/document-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemorySourceDao } from '../dao/memory/source-dao'
import { MemoryStore } from '../dao/memory/store'
import { NotFoundError, ValidationError } from '../errors'
import { FixedClock, RecordingPublisher, SequenceIds } from '../testing/fakes'
import { DocumentService } from './document-service'
import { MaskService } from './mask-service'
import { UsedItems } from './used-items'
import { MemorySourceStore } from '../testing/fakes'
import { MemoryWorkflowDao } from '../dao/memory/workflow-dao'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const SHAPED: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [5, 5] },
    },
  ],
}

async function setUp(steps: ReadonlyArray<PipelineStep>) {
  const store = new MemoryStore()
  const sources = new MemorySourceDao(store)
  const documentDao = new MemoryDocumentDao(store)
  const documents = new DocumentService({
    luts: new MemoryLutDao(store),
    documents: documentDao,
    sources,
    clock: new FixedClock(),
    ids: new SequenceIds('doc'),
    cleanup: { onDocumentDeleted: async () => {} },
    changes: new RecordingPublisher(),
    usedItems: new UsedItems({
      documents: documentDao,
      workflows: new MemoryWorkflowDao(store),
    }),
    strokeByteLimit: Number.MAX_SAFE_INTEGER,
    depthByteLimit: Number.MAX_SAFE_INTEGER,
  })
  let view = await documents.createBlank(
    ANN,
    { width: 40, height: 20, background: 'transparent' },
    'Masks',
  )
  for (const [index, step] of steps.entries())
    view = await documents.change(ANN, view.id, view.revision, {
      type: 'add-step',
      step,
      index,
    })
  return {
    view,
    documents,
    service: new MaskService({
      documents: documentDao,
      sources,
      sourceStore: new MemorySourceStore(),
    }),
  }
}

describe('loading a mask as a selection in the core (masks decision 16)', () => {
  it("gives the shape that loads a step's mask onto a pixel layer, from the document as it is saved", async () => {
    const layer = createPixelLayerStep()
    const blur = { ...createSharpStep('blur', {}), mask: asStepMask(SHAPED) }
    const { view, service } = await setUp([layer, blur])

    const shape = await service.loadedMaskShape(ANN, view.id, blur.id, layer.id)

    expect(shape).toMatchObject({ kind: 'mask', mask: { mask: SHAPED } })
  })

  it("refuses in the core's words, and a document that is not the actor's", async () => {
    const layer = createPixelLayerStep()
    const { view, service } = await setUp([layer])

    await expect(
      service.loadedMaskShape(ANN, view.id, layer.id, layer.id),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.loadedMaskShape(ANN, view.id, layer.id, layer.id),
    ).rejects.toThrow(/has no mask/)
    await expect(
      service.loadedMaskShape(BEA, view.id, layer.id, layer.id),
    ).rejects.toThrow(NotFoundError)
  })
})

describe('moving or copying a mask in the core (masks decision 17)', () => {
  it("gives the mask a step gets, from the document as it is saved, refused in the core's words", async () => {
    const layer = { ...createPixelLayerStep(), mask: asStepMask(SHAPED) }
    const blur = createSharpStep('blur', {})
    const { view, service } = await setUp([layer, blur])

    const mask = await service.transferredMask(ANN, view.id, layer.id, blur.id)

    expect(mask).toMatchObject({ steps: [{ shape: { kind: 'mask' } }] })
    await expect(
      service.transferredMask(ANN, view.id, blur.id, layer.id),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.transferredMask(BEA, view.id, layer.id, blur.id),
    ).rejects.toThrow(NotFoundError)
  })
})

describe('the edge of a selection whose loaded mask only the server can read (masks decision 16)', () => {
  const CLIP: ReadonlyArray<[number, number]> = [
    [0, 0],
    [40, 0],
    [40, 20],
    [0, 20],
  ]
  const PAINTING_HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a81'
  const PAINTED_RIGHT: Selection = {
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: {
          kind: 'mask',
          mask: {
            mask: {
              density: 100,
              painting: { head: PAINTING_HEAD, count: 1 },
              steps: [{ op: 'painting' }],
            },
            painting: [
              {
                tool: 'fill',
                id: PAINTING_HEAD,
                colour: '#ffffff',
                opacity: 100,
                outline: [
                  [20, 0],
                  [40, 0],
                  [40, 20],
                  [20, 20],
                ],
                clip: [
                  [0, 0],
                  [40, 0],
                  [40, 20],
                  [0, 20],
                ],
              },
            ],
            canvas: { width: 40, height: 20 },
          },
        },
      },
    ],
  }

  it('is drawn by the server as the browser draws any other, as a picture', async () => {
    const { service } = await setUp([])

    const outline = await service.selectionOutline(ANN, {
      selection: PAINTED_RIGHT,
      clip: CLIP,
      longestSide: 40,
    })

    expect(outline).toMatchObject({
      box: { left: 0, top: 0, right: 40, bottom: 20 },
      scale: 1,
      width: 40,
      height: 20,
    })
    const { default: sharp } = await import('sharp')
    const { data } = await sharp(Buffer.from(outline.png, 'base64'))
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(data[(10 * 40 + 20) * 4 + 3]).toBe(255)
    expect(data[(10 * 40 + 5) * 4 + 3]).toBe(0)
  })

  it("refuses a selection that reads an image that is not the actor's", async () => {
    const { service } = await setUp([])
    const foreign: Selection = {
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: {
            kind: 'mask',
            mask: {
              mask: {
                density: 100,
                steps: [
                  {
                    op: 'image',
                    mode: 'add',
                    strength: 100,
                    image: {
                      sourceId: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a82',
                      channel: 'alpha',
                      fit: 'stretch',
                      anchor: 'centre',
                      x: 0,
                      y: 0,
                      scale: 100,
                      rotation: 0,
                    },
                  },
                ],
              },
              canvas: { width: 40, height: 20 },
            },
          },
        },
      ],
    }

    await expect(
      service.selectionOutline(ANN, {
        selection: foreign,
        clip: CLIP,
        longestSide: 40,
      }),
    ).rejects.toThrow(ValidationError)
  })
})

describe('seeing a mask while it is edited, for a mask only the server can read (masks section 6)', () => {
  const CLIP: ReadonlyArray<[number, number]> = [
    [0, 0],
    [40, 0],
    [40, 20],
    [0, 20],
  ]
  const HIDE_ROW = '00000000-0000-4000-8000-000000000001'

  async function greysOf(png: string): Promise<Uint8Array> {
    const { default: sharp } = await import('sharp')
    const { data } = await sharp(Buffer.from(png, 'base64'))
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true })
    return data
  }

  it("draws a mask's greys with its painting, read from the document as it is saved", async () => {
    const maskLayer = createMaskLayerStep(REVEAL_ALL)
    const { view, documents, service } = await setUp([maskLayer])
    await documents.change(ANN, view.id, view.revision, {
      type: 'add-mask-stroke',
      stepId: maskLayer.id,
      stroke: {
        id: HIDE_ROW,
        tool: 'paint',
        colour: '#000000',
        brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
        points: [
          [0, 10, 1],
          [40, 10, 1],
        ],
        clip: [
          [0, 0],
          [40, 0],
          [40, 20],
          [0, 20],
        ],
      },
    })

    const drawn = await service.maskView(ANN, view.id, maskLayer.id, {
      of: 'mask',
      clip: CLIP,
      longestSide: 40,
    })

    expect(drawn).toMatchObject({
      box: { left: 0, top: 0, right: 40, bottom: 20 },
      scale: 1,
      width: 40,
      height: 20,
    })
    const greys = await greysOf(drawn.png)
    expect(greys[10 * 40 + 20]).toBe(0)
    expect(greys[2 * 40 + 20]).toBe(255)
  })

  it("draws a pixel layer's selection in Quick Mask, all hidden when nothing is selected", async () => {
    const layer = createPixelLayerStep()
    const { view, service } = await setUp([layer])

    const drawn = await service.maskView(ANN, view.id, layer.id, {
      of: 'selection',
      clip: CLIP,
      longestSide: 40,
    })

    expect((await greysOf(drawn.png)).every((grey) => grey === 0)).toBe(true)
  })

  it('draws a Quick Mask painted with the brush, its strokes carried in the selection', async () => {
    const layer = createPixelLayerStep()
    const { view, documents, service } = await setUp([layer])
    const clip: Stroke['clip'] = [
      [0, 0],
      [40, 0],
      [40, 20],
      [0, 20],
    ]
    const painted = withQuickMaskStroke(
      quickMaskOf(undefined, clip, { width: 40, height: 20 }),
      {
        id: HIDE_ROW,
        tool: 'paint',
        colour: '#ffffff',
        brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
        points: [
          [0, 10, 1],
          [40, 10, 1],
        ],
        clip,
      },
    )
    await documents.change(ANN, view.id, view.revision, {
      type: 'set-selection',
      stepId: layer.id,
      selection: quickMaskSelection(painted),
    })

    const drawn = await service.maskView(ANN, view.id, layer.id, {
      of: 'selection',
      clip: CLIP,
      longestSide: 40,
    })

    const greys = await greysOf(drawn.png)
    expect(greys[10 * 40 + 20]).toBe(255)
    expect(greys[2 * 40 + 20]).toBe(0)
  })

  it("refuses a step with no mask, Quick Mask on a step that is not a pixel layer, and another person's document", async () => {
    const layer = createPixelLayerStep()
    const blur = createSharpStep('blur', {})
    const { view, service } = await setUp([layer, blur])

    await expect(
      service.maskView(ANN, view.id, layer.id, {
        of: 'mask',
        clip: CLIP,
        longestSide: 40,
      }),
    ).rejects.toThrow(/has no mask/)
    await expect(
      service.maskView(ANN, view.id, blur.id, {
        of: 'selection',
        clip: CLIP,
        longestSide: 40,
      }),
    ).rejects.toThrow(ValidationError)
    await expect(
      service.maskView(BEA, view.id, layer.id, {
        of: 'selection',
        clip: CLIP,
        longestSide: 40,
      }),
    ).rejects.toThrow(NotFoundError)
  })
})
