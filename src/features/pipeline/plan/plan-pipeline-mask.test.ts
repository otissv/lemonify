import { describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import { PAINTING_GONE } from '@/features/painting/painting'
import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createMaskLayerStep } from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import { storedStroke } from '@/server/painting/stroke-records'

const CANVAS = canvasOfSize(10, 8)
const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const TWIN = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a12'
const FILE = {
  contentHash: 'a'.repeat(64),
  path: '/data/a',
  width: 4,
  height: 4,
}

const GREY: Stroke = {
  id: '00000000-0000-4000-8000-000000000001',
  tool: 'paint',
  colour: '#808080',
  brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [[1, 1, 1]],
  clip: [
    [0, 0],
    [10, 0],
    [10, 8],
    [0, 8],
  ],
}
const RECORD = storedStroke(GREY, null)
const PAINTED: PaintStroke[] = [
  { stroke: RECORD.stroke, digest: RECORD.digest },
]

function lookups(paintings: Record<string, PaintStroke[]> = {}): PlanLookups {
  return {
    aiResultPath: async () => undefined,
    source: async (id) => (id === SOURCE || id === TWIN ? FILE : undefined),
    used: async () => undefined,
    painting: async (head) => paintings[head],
    lut: async () => undefined,
    depth: async () => undefined,
  }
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

describe('planning a mask layer (masks section 2)', () => {
  it('gives the engine the mask, the canvas it lies over, and its images as files', async () => {
    const plan = await planPipeline(
      CANVAS,
      [createMaskLayerStep(imageMask(SOURCE))],
      lookups(),
    )

    expect(plan.skipped).toEqual([])
    expect(plan.steps).toEqual([
      {
        kind: 'mask',
        mask: imageMask(SOURCE),
        space: { width: 10, height: 8 },
        images: { [SOURCE]: FILE.path },
      },
    ])
  })

  it('gives the engine its painting, and leaves it out when its strokes are gone', async () => {
    const painted: Mask = {
      density: 100,
      painting: { head: GREY.id, count: 1 },
      steps: [{ op: 'painting' }],
    }

    const ready = await planPipeline(
      CANVAS,
      [createMaskLayerStep(painted)],
      lookups({ [GREY.id]: PAINTED }),
    )
    const step = createMaskLayerStep(painted)
    const gone = await planPipeline(CANVAS, [step], lookups())

    expect(ready.steps[0]).toMatchObject({ kind: 'mask', painting: PAINTED })
    expect(gone.steps).toEqual([])
    expect(gone.skipped).toEqual([{ stepId: step.id, message: PAINTING_GONE }])
  })

  it('leaves out a mask layer whose image is gone', async () => {
    const step = createMaskLayerStep(
      imageMask('2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a99'),
    )
    const plan = await planPipeline(CANVAS, [step], lookups())

    expect(plan.steps).toEqual([])
    expect(plan.skipped).toEqual([
      { stepId: step.id, message: 'This image is no longer available.' },
    ])
  })

  it('keys the picture by the mask: a changed mask is a new picture, the same mask the same one, whatever its ids', async () => {
    const key = async (mask: Mask): Promise<string> =>
      planKey(
        await planPipeline(CANVAS, [createMaskLayerStep(mask)], lookups()),
      )

    expect(await key(imageMask(SOURCE))).toBe(await key(imageMask(TWIN)))
    expect(await key({ ...imageMask(SOURCE), density: 40 })).not.toBe(
      await key(imageMask(SOURCE)),
    )
  })

  it('names the painting by what is painted, not by stroke ids', async () => {
    const painted: Mask = {
      density: 100,
      painting: { head: GREY.id, count: 1 },
      steps: [{ op: 'painting' }],
    }
    const plan = await planPipeline(
      CANVAS,
      [createMaskLayerStep(painted)],
      lookups({ [GREY.id]: PAINTED }),
    )

    expect(JSON.stringify(plan.appliedIdentity)).toContain(RECORD.digest)
    expect(JSON.stringify(plan.appliedIdentity)).not.toContain(GREY.id)
  })

  it('changes nothing when switched off', async () => {
    const step = { ...createMaskLayerStep(imageMask(SOURCE)), enabled: false }
    const plan = await planPipeline(CANVAS, [step], lookups())

    expect(plan.steps).toEqual([])
    expect(await planKey(plan)).toBe(
      await planKey(await planPipeline(CANVAS, [], lookups())),
    )
  })
})
