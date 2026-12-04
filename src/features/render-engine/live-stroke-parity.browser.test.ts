import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { canvasClip, layerFrame } from '@/features/painting/layer-space'
import type { Stroke, StrokePoint } from '@/features/painting/stroke'
import { savedStroke } from '@/features/painting/stroke-digest'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type {
  PaintStroke,
  PlanLayer,
} from '@/features/pipeline/plan/plan-steps'
import { compareWithSharp } from '@/features/render-engine/parity'
import { createRenderResources } from '@/features/render-engine/render-executor'
import { RenderProgram } from '@/features/render-engine/programs'
import type {
  PassDraw,
  Pixels,
  Renderer,
} from '@/features/render-engine/renderer'
import { DAB_NUMBERS } from '@/features/render-engine/stroke-draws'
import {
  enginesUnderTest,
  startRenderer,
} from '@/features/render-engine/testing/browser/engines-under-test'
import { renderPicture } from '@/features/render-engine/testing/browser/plan-drawing'
import {
  drawInRegions,
  pixelsOf,
} from '@/features/render-engine/testing/browser/sharp-reference'
import { SharpPicture } from '@/features/render-engine/testing/sharp-picture'
import type { SharpRender } from '@/features/render-engine/testing/sharp-picture'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

const CANVAS_SIZE = { width: 320, height: 240 }
const IMAGE_SIZE = { width: 160, height: 120 }
const REGION = 96
/** Points the pen moves between the changes drawn, so a change adds dabs; the software GPU of the tests is slow. */
const CHANGE_EVERY = 3
/** Each change is drawn region by region and read back, on a software GPU. */
const CHANGES_TIMEOUT_MS = 120_000
const BRUSH = { size: 22, hardness: 70, opacity: 80, flow: 60, spacing: 10 }

/** The pen's path, a point every few pixels, as a drag gives it. */
function dragPath(): StrokePoint[] {
  const points: StrokePoint[] = []
  for (let step = 0; step <= 40; step += 1) {
    const x = 60 + step * 5
    points.push([x, 120 + Math.sin(step / 4) * 60, 0.5 + step / 80])
  }
  return points
}

function stroke(
  index: number,
  points: ReadonlyArray<StrokePoint>,
  colour: string,
): Stroke {
  const frame = layerFrame(CANVAS_SIZE, IMAGE_SIZE, DEFAULT_LAYER_SETTINGS)
  const [a, b, c, d] = canvasClip(CANVAS_SIZE, frame)
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined
  ) {
    throw new Error('A clip has four corners.')
  }
  return {
    tool: 'paint',
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    colour,
    brush: BRUSH,
    points: [...points],
    clip: [a, b, c, d],
  }
}

/** Strokes saved before the one being drawn, crossing its path. */
const SAVED: ReadonlyArray<PaintStroke> = [0, 1, 2].map((index) => ({
  stroke: stroke(
    index,
    [
      [80 + index * 50, 50, 1],
      [120 + index * 50, 200, 1],
    ],
    ['#e74c3c', '#2ecc71', '#3498db'][index] ?? '#000000',
  ),
  digest: `saved/${index}`,
}))

/** The layer with the saved strokes and the first `count` points of the stroke being drawn, simplified and named as the editor gives each change. */
function revision(count: number): SharpRender {
  const live: PaintStroke = {
    stroke: savedStroke(stroke(9, dragPath().slice(0, count), '#8e44ad')),
    digest: `saved/2/live/${count}`,
  }
  const layer: PlanLayer = {
    kind: 'layer',
    ...DEFAULT_LAYER_SETTINGS,
    path: SharpPicture.Overlay,
    painting: [...SAVED, live],
  }
  return { input: { kind: 'file', path: SharpPicture.Scene }, steps: [layer] }
}

/** Draws each revision in turn on one engine's resources, as the canvas draws a stroke while it is drawn, and gives the last. */
interface Drawn {
  pixels: Pixels
  /** How many dabs the engine drew, over every change. */
  dabs: number
}

/** Draws each revision in turn on one engine's resources, as the canvas draws a stroke while it is drawn, and gives the last, and how many dabs it took. */
async function drawnRevisionByRevision(
  renderer: Renderer,
  counts: ReadonlyArray<number>,
): Promise<Drawn> {
  const resources = createRenderResources(renderer)
  let dabs = 0
  const runPass = renderer.runPass.bind(renderer)
  renderer.runPass = (pass: PassDraw): void => {
    if (pass.program === RenderProgram.Dab) {
      dabs += (pass.instances?.length ?? 0) / DAB_NUMBERS
    }
    runPass(pass)
  }
  try {
    let last: Pixels | undefined
    for (const count of counts) {
      const { picture, tiles } = await renderPicture(revision(count))
      last = await drawInRegions(
        renderer,
        picture.at(0),
        tiles,
        REGION,
        resources,
      )
    }
    if (last === undefined) throw new Error('No revision was drawn.')
    return { pixels: last, dabs }
  } finally {
    renderer.runPass = runPass
  }
}

/**
 * Decision 40: the strokes before the one being drawn are kept unrounded and
 * the dabs of the one being drawn kept between its changes, each change
 * drawing only its new dabs. The picture must be the one drawn from nothing,
 * pixel for pixel, and so pass decision 16's rule against the server.
 */
describe.each(enginesUnderTest())(
  'a stroke drawn change by change on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it(
      "gives the picture drawn from nothing, pixel for pixel, and the server's, drawing under half the dabs",
      async () => {
        const total = dragPath().length
        const counts = Array.from(
          { length: Math.ceil((total - 1) / CHANGE_EVERY) },
          (_, index) => Math.min(total, 2 + index * CHANGE_EVERY),
        )
        const renderer = await start()
        const changed = await drawnRevisionByRevision(renderer, counts)
        const whole = await drawnRevisionByRevision(renderer, [total])
        expect(changed.pixels.data).toEqual(whole.pixels.data)
        let fromNothing = 0
        for (const count of counts) {
          fromNothing += (await drawnRevisionByRevision(renderer, [count])).dabs
        }
        expect(
          changed.dabs,
          `${changed.dabs} dabs change by change, ${fromNothing} each from nothing`,
        ).toBeLessThan(fromNothing / 2)
        const expected = pixelsOf(await commands.sharpRender(revision(total)))
        const result = compareWithSharp(changed.pixels, expected)
        expect(
          result,
          `${result.withinShare} within, ${result.worstDifference} at worst`,
        ).toMatchObject({ sameSize: true, passes: true })
      },
      CHANGES_TIMEOUT_MS,
    )
  },
)
