import { describe, expect, it } from 'vitest'

import type { StepMask } from '@/features/masks/mask'
import { paintedStroke } from '@/features/painting/stroke-digest'
import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  createColourLayerStep,
  createGradientLayerStep,
} from '@/features/pipeline/fill-layer-kinds'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { browserPlan } from '@/features/pipeline/plan/browser-plan'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { PIXEL_LAYER_VERSION } from '@/features/render-engine/versions/layer-versions'
import { AREA_VERSION } from '@/features/render-engine/versions/stroke-versions'

const CANVAS = canvasOfSize(40, 20)
const HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11'

function lookups(
  painting: ReadonlyArray<Awaited<ReturnType<typeof paintedStroke>>> = [],
): PlanLookups {
  return {
    aiResultPath: async () => undefined,
    source: async () => undefined,
    used: async () => undefined,
    painting: async (head) => (head === HEAD ? [...painting] : undefined),
    lut: async () => undefined,
    depth: async () => undefined,
  }
}

const LEFT: StepMask = {
  density: 100,
  enabled: true,
  pinned: false,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
    },
  ],
}

/** The gradient the gradient tool paints on an empty pixel layer over the whole canvas. */
function toolGradient(id: string): Stroke {
  return {
    tool: 'gradient',
    type: 'linear',
    from: [0, 10],
    to: [40, 10],
    stops: [
      { colour: '#ff0000', at: 0 },
      { colour: '#0000ff', at: 100 },
    ],
    opacity: 100,
    id,
    clip: [
      [0, 0],
      [40, 0],
      [40, 20],
      [0, 20],
    ],
  }
}

describe('planning a fill layer (fill layers to-do)', () => {
  it('draws a gradient layer exactly as an empty pixel layer painted by the gradient tool with the same settings', async () => {
    const layer = {
      ...createGradientLayerStep({
        stops: [
          { colour: '#ff0000', at: 0 },
          { colour: '#0000ff', at: 100 },
        ],
      }),
      opacity: 60,
      blend: 'multiply' as const,
    }
    const toolStroke = await paintedStroke(toolGradient(layer.id), undefined)
    const painted = {
      ...createPixelLayerStep(),
      opacity: 60,
      blend: 'multiply' as const,
      painting: { head: HEAD, count: 1 },
    }

    const fill = await planPipeline(CANVAS, [layer], lookups())
    const tool = await planPipeline(CANVAS, [painted], lookups([toolStroke]))

    expect(fill.skipped).toEqual([])
    expect(fill.applied.map(({ id }) => id)).toEqual([layer.id])
    expect(fill.steps).toEqual(tool.steps)
    expect(fill.steps[0]).toEqual({
      kind: 'layer',
      painting: [toolStroke],
      ...layerSettingsOf(layer),
    })
  })

  it('draws a colour layer as a fill of the whole canvas', async () => {
    const layer = createColourLayerStep({ colour: '#336699' })
    const plan = await planPipeline(CANVAS, [layer], lookups())

    expect(plan.steps[0]).toMatchObject({
      kind: 'layer',
      painting: [
        {
          stroke: {
            tool: 'fill',
            colour: '#336699',
            opacity: 100,
            outline: [
              [0, 0],
              [40, 0],
              [40, 20],
              [0, 20],
            ],
          },
        },
      ],
    })
    expect(plan.steps[0]).not.toHaveProperty('path')
  })

  it('keys the picture by its fill, its placement and the canvas, not by its id', async () => {
    const layer = createColourLayerStep({ colour: '#336699' })
    const key = async (
      step: ReturnType<typeof createColourLayerStep>,
      canvas = CANVAS,
    ): Promise<string> => planKey(await planPipeline(canvas, [step], lookups()))

    const mine = await key(layer)
    expect(await key({ ...layer, id: crypto.randomUUID() })).toBe(mine)
    expect(await key({ ...layer, fill: { colour: '#336698' } })).not.toBe(mine)
    expect(await key({ ...layer, x: 4 })).not.toBe(mine)
    expect(await key(layer, canvasOfSize(41, 20))).not.toBe(mine)
  })

  it('leaves a fill layer that is off out of the picture', async () => {
    const off = { ...createGradientLayerStep(), enabled: false }
    const plan = await planPipeline(CANVAS, [off], lookups())
    expect(plan.steps).toEqual([])
  })

  it('is limited by its layer mask like any layer', async () => {
    const layer = { ...createColourLayerStep(), mask: LEFT }
    const [masked] = (await planPipeline(CANVAS, [layer], lookups())).steps

    expect(masked).toMatchObject({
      kind: 'masked',
      mask: { placement: layerSettingsOf(layer) },
      steps: [expect.objectContaining({ kind: 'layer' })],
      stepIds: [layer.id],
    })
  })

  it('is drawn in the browser like a painted pixel layer', async () => {
    const gradient = createGradientLayerStep()
    const colour = createColourLayerStep()
    const plan = await browserPlan(
      { canvas: CANVAS, steps: [gradient, colour] },
      lookups(),
      BROWSER_VERSIONS,
    )

    expect(plan.steps.map(({ stepId }) => stepId)).toEqual([
      gradient.id,
      colour.id,
    ])
    for (const step of plan.steps) {
      expect(step.version).toBe(PIXEL_LAYER_VERSION)
      expect(step.strokes).toEqual([AREA_VERSION])
    }
  })
})
