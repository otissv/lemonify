import { describe, expect, it } from 'vitest'

import { DEFAULT_GRADIENT_SETTINGS } from '@/features/painting/brush-settings'
import { GradientStrokeSchema, StrokeSchema } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  COLOUR_LAYER_KIND,
  GRADIENT_LAYER_KIND,
  createColourLayerStep,
  createGradientLayerStep,
  fillLayerStroke,
  isFillLayer,
} from '@/features/pipeline/fill-layer-kinds'
import {
  LAYER_KINDS,
  isLayerStep,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import { layerNames } from '@/features/pipeline/layer-names'
import { PipelineSchema, createSharpStep } from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'

const CANVAS = canvasOfSize(200, 100)
const NO_IMAGES = (): Promise<undefined> => Promise.resolve(undefined)
const WHOLE_FRAME = [
  [0, 0],
  [200, 0],
  [200, 100],
  [0, 100],
]

describe('fill layers (fill layers to-do)', () => {
  it('are layers of their own kinds, with no tools, images or used items', () => {
    expect(GRADIENT_LAYER_KIND).toBe('gradient-layer')
    expect(COLOUR_LAYER_KIND).toBe('colour-layer')
    expect(Object.keys(LAYER_KINDS)).toContain(GRADIENT_LAYER_KIND)
    expect(Object.keys(LAYER_KINDS)).toContain(COLOUR_LAYER_KIND)
    for (const step of [createGradientLayerStep(), createColourLayerStep()]) {
      expect(isLayerStep(step)).toBe(true)
      expect(isFillLayer(step)).toBe(true)
      const kind = layerKind(step)
      expect(kind.tools).toEqual([])
      expect(kind.sourceIds(step)).toEqual([])
      expect(kind.uses(step)).toBeUndefined()
      expect(kind.withImage).toBeUndefined()
      expect(kind.problem(step)).toBeUndefined()
    }
    expect(isFillLayer(createSharpStep('blur'))).toBe(false)
  })

  it('start as a black to white gradient from left to right, and a black colour, at full opacity', () => {
    const gradient = createGradientLayerStep()
    expect(gradient.fill).toEqual({
      type: 'linear',
      from: [0, 50],
      to: [100, 50],
      stops: DEFAULT_GRADIENT_SETTINGS.stops,
    })
    expect(gradient.opacity).toBe(100)
    expect(createColourLayerStep().fill).toEqual({ colour: '#000000' })
    expect(createColourLayerStep({ colour: '#ff8000' }).fill).toEqual({
      colour: '#ff8000',
    })
  })

  it('are saved in a pipeline, and refused with a fill that is not whole', () => {
    const gradient = createGradientLayerStep()
    const colour = createColourLayerStep()
    expect(PipelineSchema.safeParse(pipelineOf(gradient, colour)).success).toBe(
      true,
    )
    const refused: unknown[] = [
      { ...gradient, fill: { ...gradient.fill, to: gradient.fill.from } },
      {
        ...gradient,
        fill: { ...gradient.fill, stops: gradient.fill.stops.slice(1) },
      },
      { ...gradient, fill: { colour: '#ff0000' } },
      { ...colour, fill: { colour: 'red' } },
      { ...colour, fill: { colour: '#ff0000', extra: 1 } },
      { ...colour, sourceId: 'a' },
    ]
    for (const step of refused) {
      expect(
        PipelineSchema.safeParse({ ...pipelineOf(), steps: [step] }).success,
      ).toBe(false)
    }
  })

  it("draws a gradient layer as the gradient tool's stroke over the whole layer, its ends a share of the canvas", () => {
    const step = createGradientLayerStep({
      type: 'radial',
      from: [25, 50],
      to: [75, 0],
      stops: [
        { colour: '#ff0000', at: 10 },
        { colour: '#0000ff', at: 90 },
      ],
    })
    const stroke = fillLayerStroke(step, CANVAS)
    expect(GradientStrokeSchema.parse(stroke)).toEqual({
      tool: 'gradient',
      type: 'radial',
      from: [50, 50],
      to: [150, 0],
      stops: [
        { colour: '#ff0000', at: 10 },
        { colour: '#0000ff', at: 90 },
      ],
      opacity: 100,
      id: step.id,
      clip: WHOLE_FRAME,
    })
  })

  it('draws a colour layer as a fill of the whole layer', () => {
    const step = createColourLayerStep({ colour: '#336699' })
    expect(StrokeSchema.parse(fillLayerStroke(step, CANVAS))).toEqual({
      tool: 'fill',
      colour: '#336699',
      opacity: 100,
      outline: WHOLE_FRAME,
      id: step.id,
      clip: WHOLE_FRAME,
    })
  })

  it('plans as a layer with no image painted with its one stroke, keyed by its settings', async () => {
    const step = createColourLayerStep({ colour: '#336699' })
    const plan = await layerKind(step).plan(step, NO_IMAGES, CANVAS)
    expect(plan.state).toBe('painted')
    if (plan.state !== 'painted') return
    expect(plan.strokes.map(({ stroke }) => stroke)).toEqual([
      fillLayerStroke(step, CANVAS),
    ])
    expect(plan.strokes[0]?.digest).toMatch(/^[0-9a-f]{64}$/)
    expect(plan.identity).toEqual(step)
  })

  it('shows what it fills with in its row', () => {
    const names = layerNames({ documents: [], workflows: [], sources: [] })
    expect(
      layerKind(createGradientLayerStep()).display(
        createGradientLayerStep(),
        names,
      ),
    ).toEqual({ text: 'Linear gradient · 2 colour stops', problem: false })
    const faded = {
      ...createColourLayerStep({ colour: '#ff8000' }),
      opacity: 40,
      blend: 'multiply' as const,
    }
    expect(layerKind(faded).display(faded, names)).toEqual({
      text: '#ff8000 · 40% · multiply',
      problem: false,
    })
  })
})
