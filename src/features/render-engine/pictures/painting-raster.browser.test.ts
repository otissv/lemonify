import { afterEach, describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import type { PaintScale } from '@/features/painting/stroke-geometry'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { PlanLayer } from '@/features/pipeline/plan/plan-steps'
import { paintingRaster } from '@/features/render-engine/pictures/painting-raster'
import type { Renderer } from '@/features/render-engine/renderer'
import {
  enginesUnderTest,
  startRenderer,
} from '@/features/render-engine/testing/browser/engines-under-test'
import { drawRender } from '@/features/render-engine/testing/browser/plan-drawing'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

const CANVAS = canvasOfSize(160, 120)
const CLIP: Stroke['clip'] = [
  [0, 0],
  [160, 0],
  [160, 120],
  [0, 120],
]
/** Rounding a level either way where the CPU and a GPU work in different float widths. */
const TOLERANCE = 1

function stroke(
  index: number,
  colour: string,
  brush: { size: number; hardness: number; opacity: number; flow: number },
  points: Array<[number, number, number]>,
): Stroke {
  return {
    tool: 'paint',
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    clip: CLIP,
    colour,
    brush: { ...brush, spacing: 25 },
    points,
  }
}

const STROKES: Stroke[] = [
  stroke(1, '#000000', { size: 24, hardness: 80, opacity: 100, flow: 100 }, [
    [10, 10, 1],
    [80, 70, 1],
    [150, 20, 0.6],
  ]),
  stroke(2, '#808080', { size: 6, hardness: 0, opacity: 60, flow: 40 }, [
    [5, 100, 1],
    [155, 90, 1],
  ]),
  stroke(3, '#ffffff', { size: 3, hardness: 100, opacity: 100, flow: 100 }, [
    [20, 60, 1],
    [140, 60, 1],
  ]),
]

/** The painting as a GPU engine draws a painted layer of it on a clear canvas. */
async function drawnByEngine(
  renderer: Renderer,
  strokes: ReadonlyArray<Stroke>,
): Promise<Uint8Array> {
  const layer: PlanLayer = {
    kind: 'layer',
    ...DEFAULT_LAYER_SETTINGS,
    painting: strokes.map((each, index) => ({
      stroke: each,
      digest: `raster/${index}`,
    })),
  }
  const pixels = await drawRender(
    renderer,
    { input: { kind: 'canvas', canvas: CANVAS }, steps: [layer] },
    0,
    CANVAS.width,
  )
  return pixels.data
}

/** The CPU raster placed on the same clear canvas. */
function drawnHere(
  strokes: ReadonlyArray<Stroke>,
  scale: PaintScale,
): Uint8Array {
  const raster = paintingRaster(strokes, scale)
  const data = new Uint8Array(CANVAS.width * CANVAS.height * 4)
  for (let row = 0; row < raster.height; row += 1)
    for (let column = 0; column < raster.width; column += 1) {
      const x = raster.left + column
      const y = raster.top + row
      if (x < 0 || y < 0 || x >= CANVAS.width || y >= CANVAS.height) continue
      const from = (row * raster.width + column) * 4
      data.set(raster.data.subarray(from, from + 4), (y * CANVAS.width + x) * 4)
    }
  return data
}

/** The largest difference of any channel of any pixel, colour counted multiplied by alpha, as the screen shows it. */
function worstShown(a: Uint8Array, b: Uint8Array): number {
  let worst = 0
  for (let at = 0; at < a.length; at += 4) {
    const alphaA = a[at + 3] ?? 0
    const alphaB = b[at + 3] ?? 0
    worst = Math.max(worst, Math.abs(alphaA - alphaB))
    for (let channel = 0; channel < 3; channel += 1)
      worst = Math.max(
        worst,
        Math.abs(
          ((a[at + channel] ?? 0) * alphaA) / 255 -
            ((b[at + channel] ?? 0) * alphaB) / 255,
        ),
      )
  }
  return worst
}

/**
 * The CPU raster a mask's painting is read from in the browser (masks
 * decisions 9 and 23) against the GPU engines' painted layer, which passes
 * the server's parity check: the two must draw the same pixels.
 */
describe.each(enginesUnderTest())(
  'a mask painting on the CPU as $kind draws it',
  (engine) => {
    it('draws hard, soft and small brushes the same', async () => {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      expect(
        worstShown(
          await drawnByEngine(renderer, STROKES),
          drawnHere(STROKES, { x: 1, y: 1 }),
        ),
      ).toBeLessThanOrEqual(TOLERANCE)
    })

    it('draws more strokes than a group holds the same', async () => {
      const many: Stroke[] = []
      for (let index = 0; index < 20; index += 1)
        many.push(
          stroke(
            10 + index,
            index % 2 === 0 ? '#202020' : '#e0e0e0',
            { size: 10, hardness: 50, opacity: 70, flow: 80 },
            [
              [5 + index * 7, 5, 1],
              [10 + index * 7, 115, 1],
            ],
          ),
        )
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      expect(
        worstShown(
          await drawnByEngine(renderer, many),
          drawnHere(many, { x: 1, y: 1 }),
        ),
      ).toBeLessThanOrEqual(TOLERANCE)
    })
  },
)
