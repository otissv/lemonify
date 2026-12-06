import { describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'

const CANVAS = canvasOfSize(20, 10)
const LAYER_IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a01'
const MASK_IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a02'
const STROKE_ID = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a03'
const file = (path: string) => ({
  contentHash: 'a'.repeat(64),
  path,
  width: 20,
  height: 10,
})

const APPLIED: Stroke = {
  tool: 'clear',
  id: STROKE_ID,
  clip: [
    [-100, -100],
    [100, -100],
    [100, 100],
    [-100, 100],
  ],
  mask: {
    mask: {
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
    },
    canvas: { width: 20, height: 10 },
  },
}

function lookups(images: Record<string, string>): PlanLookups {
  return {
    aiResultPath: async () => undefined,
    source: async (id) =>
      images[id] === undefined ? undefined : file(images[id]),
    used: async () => undefined,
    painting: async (head) =>
      head === STROKE_ID
        ? [{ stroke: APPLIED, digest: 'd'.repeat(64) }]
        : undefined,
  }
}

describe('a layer with a mask applied to it (masks decision 15)', () => {
  const layer = {
    ...createPixelLayerStep(LAYER_IMAGE),
    painting: { head: STROKE_ID, count: 1, sources: [MASK_IMAGE] },
  }

  it('gives the engine each library image its applied mask reads, resolved to a file', async () => {
    const plan = await planPipeline(
      CANVAS,
      [layer],
      lookups({ [LAYER_IMAGE]: '/data/layer', [MASK_IMAGE]: '/data/mask' }),
    )

    expect(plan.steps).toEqual([
      expect.objectContaining({
        kind: 'layer',
        painting: [
          {
            stroke: APPLIED,
            digest: 'd'.repeat(64),
            maskImages: { [MASK_IMAGE]: '/data/mask' },
          },
        ],
      }),
    ])
  })

  it('leaves the layer out when one of those images is gone', async () => {
    const plan = await planPipeline(
      CANVAS,
      [layer],
      lookups({ [LAYER_IMAGE]: '/data/layer' }),
    )

    expect(plan.steps).toEqual([])
    expect(plan.skipped).toEqual([
      { stepId: layer.id, message: 'This image is no longer available.' },
    ])
  })
})
