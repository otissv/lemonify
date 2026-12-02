import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { DEFAULT_LAYER_SETTINGS, LAYER_BLENDS } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
import {
  compareWithSharp,
  compareZoomedOut,
} from '@/features/render-engine/parity'
import { placeLayer } from '@/features/render-engine/pictures/placed-layer'
import type { Pixels, Renderer } from '@/features/render-engine/renderer'
import {
  enginesUnderTest,
  startRenderer,
} from '@/features/render-engine/testing/browser/engines-under-test'
import {
  drawInRegions,
  pixelsOf,
  testImage,
} from '@/features/render-engine/testing/browser/sharp-reference'
import { SharpPicture } from '@/features/render-engine/testing/sharp-picture'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

interface LayerCase {
  name: string
  canvas: SharpPicture
  image: SharpPicture
  settings: Partial<LayerSettings>
}

const ANGLED_CASES: ReadonlyArray<LayerCase> = [
  {
    name: 'keeps its size',
    canvas: SharpPicture.Scene,
    image: SharpPicture.Overlay,
    settings: {},
  },
  {
    name: 'shrinks',
    canvas: SharpPicture.Scene,
    image: SharpPicture.Cutout,
    settings: { scale: 37, opacity: 60, blend: 'multiply' },
  },
  {
    name: 'grows',
    canvas: SharpPicture.Scene,
    image: SharpPicture.Overlay,
    settings: { fit: 'original', scale: 230, blend: 'screen' },
  },
  {
    name: 'grows one side and shrinks the other',
    canvas: SharpPicture.Scene,
    image: SharpPicture.Overlay,
    settings: { fit: 'stretch', scale: 40 },
  },
  {
    name: 'turns',
    canvas: SharpPicture.Scene,
    image: SharpPicture.Overlay,
    settings: { rotation: 30 },
  },
  {
    name: 'shrinks and turns',
    canvas: SharpPicture.Scene,
    image: SharpPicture.Cutout,
    settings: {
      scale: 45,
      rotation: -135,
      anchor: 'northwest',
      x: -15,
      y: 5,
      blend: 'overlay',
    },
  },
  {
    name: 'grows and turns',
    canvas: SharpPicture.Scene,
    image: SharpPicture.Overlay,
    settings: { scale: 170, rotation: 77, opacity: 55, blend: 'difference' },
  },
  {
    name: 'turns a quarter',
    canvas: SharpPicture.Scene,
    image: SharpPicture.Cutout,
    settings: { fit: 'cover', rotation: 90, anchor: 'southeast' },
  },
  {
    name: 'fits inside and is moved off the edge',
    canvas: SharpPicture.Cutout,
    image: SharpPicture.Scene,
    settings: { fit: 'contain', scale: 80, x: 150, y: -40, rotation: 12 },
  },
]

const BLEND_CASES: ReadonlyArray<LayerCase> = LAYER_BLENDS.map((blend) => ({
  name: `blends ${blend}`,
  canvas: SharpPicture.Cutout,
  image: SharpPicture.Overlay,
  settings: { fit: 'original', scale: 150, opacity: 80, blend, x: 20, y: -10 },
}))

function settingsOf(changes: Partial<LayerSettings>): LayerSettings {
  return { ...DEFAULT_LAYER_SETTINGS, ...changes }
}

/** Regions smaller than the pictures, so their edges cut through every layer. */
const FULL_SIZE_REGION = 96
const ZOOMED_OUT_REGION = 64

/**
 * The parity check of decision 26 for layers: a layer put on the canvas by
 * the engines, drawn region by region as the canvas draws its tiles, against
 * the server's own layer compositor. At full size every region put together
 * must pass decision 16's rule; a view half the size is compared with the
 * server's picture shrunk to it, on average.
 */
describe.each(enginesUnderTest())(
  'layers as the server composites them, on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    async function drawLayer(layer: LayerCase, level: number): Promise<Pixels> {
      const renderer = await start()
      const canvas = await testImage(layer.canvas)
      const image =
        layer.image === layer.canvas ? canvas : await testImage(layer.image)
      const placed = placeLayer(
        canvas.picture.at(level),
        image.picture,
        settingsOf(layer.settings),
        level,
      )
      const tiles = image === canvas ? [canvas.tile] : [canvas.tile, image.tile]
      return drawInRegions(
        renderer,
        placed,
        tiles,
        level === 0 ? FULL_SIZE_REGION : ZOOMED_OUT_REGION,
      )
    }

    it.each([...ANGLED_CASES, ...BLEND_CASES])(
      '$name at full size, region by region',
      async (layer) => {
        const actual = await drawLayer(layer, 0)
        const expected = pixelsOf(
          await commands.sharpLayer({
            canvas: layer.canvas,
            image: layer.image,
            settings: settingsOf(layer.settings),
          }),
        )
        const result = compareWithSharp(actual, expected)
        expect(
          result,
          `${result.withinShare} within, ${result.worstDifference} at worst`,
        ).toMatchObject({ sameSize: true, passes: true })
      },
    )

    it.each(ANGLED_CASES)('$name at half the size', async (layer) => {
      const actual = await drawLayer(layer, 1)
      const expected = pixelsOf(
        await commands.sharpLayer({
          canvas: layer.canvas,
          image: layer.image,
          settings: settingsOf(layer.settings),
          preview: { width: actual.width, height: actual.height },
        }),
      )
      const result = compareZoomedOut(actual, expected)
      expect(result, `${result.averageDifference} on average`).toMatchObject({
        sameSize: true,
        passes: true,
      })
    })
  },
)
