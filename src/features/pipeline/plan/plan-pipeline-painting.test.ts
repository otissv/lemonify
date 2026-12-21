import { describe, expect, it } from 'vitest'

import { PAINTING_GONE } from '@/features/painting/painting'
import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'

import { storedStroke } from '@/server/painting/stroke-records'
import type { StrokeRecord } from '@/server/painting/stroke-records'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'

const CANVAS = canvasOfSize(10, 10)
const SOURCE = {
  contentHash: 'a'.repeat(64),
  path: '/data/source',
  width: 10,
  height: 10,
}

function stroke(id: number, colour = '#ff0000'): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool: 'paint',
    colour,
    brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [[1, 1, 1]],
    clip: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
  }
}

function chainOf(strokes: ReadonlyArray<Stroke>): PaintStroke[] {
  const chain: PaintStroke[] = []
  let parent: StrokeRecord | null = null
  for (const each of strokes) {
    parent = storedStroke(each, parent)
    chain.push({ stroke: parent.stroke, digest: parent.digest })
  }
  return chain
}

function lookups(paintings: Record<string, PaintStroke[]>): PlanLookups {
  return {
    aiResultPath: async () => undefined,
    source: async (id) => (id === 'base' ? SOURCE : undefined),
    used: async () => undefined,
    painting: async (head) => paintings[head],
    lut: async () => undefined,
    depth: async () => undefined,
  }
}

function painted(
  sourceId: string | undefined,
  head: string,
  count: number,
): PixelLayerStep {
  return { ...createPixelLayerStep(sourceId), painting: { head, count } }
}

const ONE = chainOf([stroke(1)])
const HEAD = ONE[0]?.stroke.id ?? ''

describe('planning a painted pixel layer', () => {
  it("gives the engine the layer's image and its strokes, first to last", async () => {
    const two = chainOf([stroke(1), stroke(2, '#00ff00')])
    const head = two[1]?.stroke.id ?? ''
    const plan = await planPipeline(
      CANVAS,
      [painted('base', head, 2)],
      lookups({ [head]: two }),
    )

    expect(plan.skipped).toEqual([])
    expect(plan.steps).toEqual([
      expect.objectContaining({
        kind: 'layer',
        path: SOURCE.path,
        painting: two,
      }),
    ])
  })

  it('draws an empty layer that is painted', async () => {
    const layer = painted(undefined, HEAD, 1)
    const plan = await planPipeline(CANVAS, [layer], lookups({ [HEAD]: ONE }))

    expect(plan.applied.map(({ id }) => id)).toEqual([layer.id])
    expect(plan.steps).toEqual([
      expect.objectContaining({ kind: 'layer', painting: ONE }),
    ])
    expect(plan.steps[0]).not.toHaveProperty('path')
    expect(plan.originalFrom).toBeUndefined()
  })

  it('keys the picture by what is painted, so strokes another User gave the same ids never share a render', async () => {
    const theirs = chainOf([stroke(1, '#0000ff')])
    const layer = painted('base', HEAD, 1)
    const key = async (
      paintings: Record<string, PaintStroke[]>,
      step: PixelLayerStep,
    ): Promise<string> =>
      await planKey(await planPipeline(CANVAS, [step], lookups(paintings)))

    const mine = await key({ [HEAD]: ONE }, layer)
    expect(
      await key({ [HEAD]: ONE }, { ...layer, id: crypto.randomUUID() }),
    ).toBe(mine)
    expect(await key({ [HEAD]: theirs }, layer)).not.toBe(mine)
    expect(await key({}, createPixelLayerStep('base'))).not.toBe(mine)
  })

  it('leaves a layer out, saying why, when its painting is gone or not whole', async () => {
    const gone = painted('base', HEAD, 1)
    const short = painted('base', HEAD, 2)
    const plan = await planPipeline(CANVAS, [gone], lookups({}))
    const shortPlan = await planPipeline(
      CANVAS,
      [short],
      lookups({ [HEAD]: ONE }),
    )

    expect(plan.skipped).toEqual([{ stepId: gone.id, message: PAINTING_GONE }])
    expect(plan.steps).toEqual([])
    expect(shortPlan.skipped).toEqual([
      { stepId: short.id, message: PAINTING_GONE },
    ])
  })

  it('still skips an empty layer that is not painted, without a problem', async () => {
    const plan = await planPipeline(
      CANVAS,
      [createPixelLayerStep()],
      lookups({}),
    )

    expect(plan.skipped).toEqual([])
    expect(plan.steps).toEqual([])
  })
})
