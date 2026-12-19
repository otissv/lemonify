import { describe, expect, it } from 'vitest'

import { withStrokeSourceIds } from '@/features/masks/stroke-sources'
import type { Mask } from '@/features/masks/mask'
import type { Selection } from '@/features/painting/selection'
import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { applyChange } from '@/features/pipeline/document-change'
import {
  remapStepSources,
  stepOperandSourceIds,
} from '@/features/pipeline/image-operands'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createPipeline } from '@/features/pipeline/pipeline'
import { planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { strokeVersion } from '@/features/render-engine/versions/selected-versions'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'

const LAYER_IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a71'
const MASK_IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a72'
const STROKE_ID = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a73'
const CLIP: Stroke['clip'] = [
  [0, 0],
  [20, 0],
  [20, 10],
  [0, 10],
]

const READS_IMAGE: Mask = {
  density: 100,
  steps: [
    {
      op: 'image',
      mode: 'add',
      strength: 100,
      image: {
        sourceId: MASK_IMAGE,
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
const LOADED: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: {
        kind: 'mask',
        mask: { mask: READS_IMAGE, canvas: { width: 20, height: 10 } },
      },
    },
  ],
}
const FILL: Stroke = {
  tool: 'fill',
  id: STROKE_ID,
  colour: '#ff0000',
  opacity: 100,
  outline: [
    [0, 0],
    [20, 0],
    [20, 10],
  ],
  clip: CLIP,
  selection: LOADED,
}

function lookups(images: Record<string, string>): PlanLookups {
  return {
    aiResultPath: async () => undefined,
    source: async (id) =>
      images[id] === undefined
        ? undefined
        : {
            contentHash: 'a'.repeat(64),
            path: images[id],
            width: 20,
            height: 10,
          },
    used: async () => undefined,
    painting: async (head) =>
      head === STROKE_ID
        ? [{ stroke: FILL, digest: 'd'.repeat(64) }]
        : undefined,
    lut: async () => undefined,
    depth: async () => undefined,
  }
}

describe('the library images a mask loaded as a selection reads (masks decision 16)', () => {
  it('are kept with the layer that holds the selection, and renamed with it', () => {
    const layer = { ...createPixelLayerStep(LAYER_IMAGE), selection: LOADED }
    const ids = new Map([
      [LAYER_IMAGE, '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a74'],
      [MASK_IMAGE, '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a75'],
    ])

    expect(stepOperandSourceIds(layer)).toEqual([LAYER_IMAGE, MASK_IMAGE])
    expect(remapStepSources(layer, ids)).toMatchObject({
      selection: {
        steps: [
          {
            shape: {
              mask: {
                mask: {
                  steps: [{ image: { sourceId: ids.get(MASK_IMAGE) } }],
                },
              },
            },
          },
        ],
      },
    })
  })

  it('are kept with the painting of a stroke painted under it', () => {
    const layer = { ...createPixelLayerStep(LAYER_IMAGE), selection: LOADED }

    const next = applyChange(createPipeline(canvasOfSize(20, 10), [layer]), {
      type: 'add-stroke',
      stepId: layer.id,
      stroke: FILL,
    })

    expect(next.steps[0]).toMatchObject({
      painting: { head: STROKE_ID, count: 1, sources: [MASK_IMAGE] },
    })
  })

  it('are renamed in the strokes painted under it when a document is moved', () => {
    const renamed = withStrokeSourceIds(
      FILL,
      new Map([[MASK_IMAGE, '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a76']]),
    )

    expect(renamed).toMatchObject({
      selection: {
        steps: [
          {
            shape: {
              mask: {
                mask: {
                  steps: [
                    {
                      image: {
                        sourceId: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a76',
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    })
  })

  it('are given to the engine, resolved to files, for the strokes painted under it', async () => {
    const layer = {
      ...createPixelLayerStep(LAYER_IMAGE),
      painting: { head: STROKE_ID, count: 1, sources: [MASK_IMAGE] },
    }

    const plan = await planPipeline(
      canvasOfSize(20, 10),
      [layer],
      lookups({ [LAYER_IMAGE]: '/data/layer', [MASK_IMAGE]: '/data/mask' }),
    )

    expect(plan.steps).toEqual([
      expect.objectContaining({
        painting: [
          {
            stroke: FILL,
            digest: 'd'.repeat(64),
            maskImages: { [MASK_IMAGE]: '/data/mask' },
          },
        ],
      }),
    ])
  })

  it('leave such strokes to the server, which reads them', () => {
    const { strokes } = BROWSER_VERSIONS
    const { selection: _selection, ...unselected } = FILL

    expect(strokeVersion(strokes, FILL)).toBeUndefined()
    expect(strokeVersion(strokes, unselected)).toBe(strokes.fill)
  })
})
