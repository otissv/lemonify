import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { BrowserStep } from '@/features/pipeline/plan/browser-plan'
import type { PlanBase } from '@/features/pipeline/plan/plan-steps'
import type { DrawContext } from '@/features/render-engine/browser-version'
import { wholeArea } from '@/features/render-engine/pictures/level-picture'
import { paintedLayer } from '@/features/render-engine/pictures/painted-layer'
import type { PaintedStroke } from '@/features/render-engine/pictures/painted-layer'
import { placeLayer } from '@/features/render-engine/pictures/placed-layer'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  recordingLeveledPicture,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'
import {
  PIXEL_LAYER_VERSION,
  PICTURE_VERSION,
} from '@/features/render-engine/versions/layer-versions'
import { PAINT_VERSION } from '@/features/render-engine/versions/stroke-versions'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'

const CANVAS = recordingPicture(
  'canvas',
  { width: 200, height: 150 },
  { width: 400, height: 300 },
)
const IMAGE = recordingLeveledPicture('image', { width: 100, height: 100 })
const INNER = recordingLeveledPicture('inner', { width: 200, height: 150 })

const SETTINGS = {
  ...DEFAULT_LAYER_SETTINGS,
  fit: 'original' as const,
  x: 10,
  opacity: 70,
}

interface Asked {
  images: string[]
  pictures: Array<{ start: PlanBase; steps: ReadonlyArray<BrowserStep> }>
}

function context(): DrawContext & { asked: Asked } {
  const asked: Asked = { images: [], pictures: [] }
  return {
    asked,
    level: 1,
    image(path) {
      asked.images.push(path)
      return IMAGE
    },
    picture(start, steps) {
      asked.pictures.push({ start, steps })
      return INNER
    },
    before() {
      throw new Error('A layer is drawn at the level of the picture.')
    },
    lut: () => {
      throw new Error('No LUT is read.')
    },
    maskImage() {
      throw new Error('This layer reads no mask image.')
    },
  }
}

function layerStep(path?: string): BrowserStep {
  return {
    stepId: 'layer',
    step: {
      kind: 'layer',
      ...SETTINGS,
      ...(path === undefined ? {} : { path }),
    },
    version: PIXEL_LAYER_VERSION,
  }
}

/** What a picture draws over the whole of it, to compare two pictures by. */
function drawnWhole(picture: {
  drawn: { width: number; height: number }
  region: typeof CANVAS.region
}) {
  return picture.region(wholeArea(picture.drawn))
}

describe('the pixel layer browser version', () => {
  it('places the layer’s image, at the level the picture is drawn at, as the server does', () => {
    const drawing = context()
    const drawn = PIXEL_LAYER_VERSION.draw(layerStep('/copy'), CANVAS, drawing)
    expect(drawing.asked.images).toEqual(['/copy'])
    expect(drawnWhole(drawn)).toEqual(
      drawnWhole(placeLayer(CANVAS, IMAGE, SETTINGS, 1)),
    )
  })

  it('leaves the picture as it is for an empty layer', () => {
    expect(PIXEL_LAYER_VERSION.draw(layerStep(), CANVAS, context())).toBe(
      CANVAS,
    )
  })

  it('refuses a step that is not a layer', () => {
    const step: BrowserStep = {
      stepId: 's',
      step: { kind: 'scale', factor: 2 },
      version: PIXEL_LAYER_VERSION,
    }
    expect(() => PIXEL_LAYER_VERSION.draw(step, CANVAS, context())).toThrow(
      RenderPlanError,
    )
  })
})

describe('the pixel layer browser version, painted', () => {
  const PAINTING: PaintStroke[] = [
    {
      stroke: {
        tool: 'paint',
        id: '00000000-0000-4000-8000-000000000001',
        colour: '#ff0000',
        brush: {
          size: 20,
          hardness: 100,
          opacity: 100,
          flow: 100,
          spacing: 10,
        },
        points: [
          [50, 50, 1],
          [150, 100, 1],
        ],
        clip: [
          [0, 0],
          [400, 0],
          [400, 300],
          [0, 300],
        ],
      },
      digest: 'a'.repeat(64),
    },
  ]

  const PAINTED: PaintedStroke[] = PAINTING.map((stroke) => ({
    ...stroke,
    version: PAINT_VERSION,
  }))

  function painted(path?: string, strokes = [PAINT_VERSION]): BrowserStep {
    const step = layerStep(path)
    if (step.step.kind !== 'layer') throw new Error('Not a layer.')
    return { ...step, step: { ...step.step, painting: PAINTING }, strokes }
  }

  it('draws its strokes on its image, each by the version the plan gave it, as the server draws a painted layer', () => {
    const drawn = PIXEL_LAYER_VERSION.draw(painted('/copy'), CANVAS, context())
    expect(drawnWhole(drawn)).toEqual(
      drawnWhole(paintedLayer(CANVAS, IMAGE, PAINTED, SETTINGS, 1)),
    )
  })

  it('draws the painting of an empty layer on its own', () => {
    const drawn = PIXEL_LAYER_VERSION.draw(painted(), CANVAS, context())
    expect(drawn).not.toBe(CANVAS)
    expect(drawnWhole(drawn)).toEqual(
      drawnWhole(paintedLayer(CANVAS, undefined, PAINTED, SETTINGS, 1)),
    )
  })

  it('refuses a painted layer whose strokes the plan gave no way to draw', () => {
    expect(() =>
      PIXEL_LAYER_VERSION.draw(painted('/copy', []), CANVAS, context()),
    ).toThrow(RenderPlanError)
  })
})

describe('the picture browser version', () => {
  it('draws the picture from its start through its steps, then places it like a layer', () => {
    const input: PlanBase = { kind: 'canvas', canvas: canvasOfSize(200, 150) }
    const step: BrowserStep = {
      stepId: 'embedded',
      step: { kind: 'embedded-document', input, steps: [], ...SETTINGS },
      version: PICTURE_VERSION,
      inner: [],
    }
    const drawing = context()
    const drawn = PICTURE_VERSION.draw(step, CANVAS, drawing)
    expect(drawing.asked.pictures).toEqual([{ start: input, steps: [] }])
    expect(drawnWhole(drawn)).toEqual(
      drawnWhole(placeLayer(CANVAS, INNER, SETTINGS, 1)),
    )
  })

  it('refuses a step that is not a picture of its own', () => {
    expect(() =>
      PICTURE_VERSION.draw(layerStep('/copy'), CANVAS, context()),
    ).toThrow(RenderPlanError)
  })
})
