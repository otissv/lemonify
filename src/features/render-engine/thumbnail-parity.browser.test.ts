import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { bitmapUrl } from '@/features/documents/bitmap-url'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { thumbnailPicture } from '@/features/pipeline/plan/render-request'
import { THUMBNAIL_MAX_SIZE } from '@/features/pipeline/step-thumbnails'
import { compareZoomedOut } from '@/features/render-engine/parity'
import type { Renderer } from '@/features/render-engine/renderer'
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

const LAYER = {
  kind: 'layer' as const,
  path: SharpPicture.Overlay,
  ...DEFAULT_LAYER_SETTINGS,
}

/** Small pictures as the step list shows them: of a picture, a picture through steps, and a layer on a picture. */
const CASES: ReadonlyArray<{ name: string; render: SharpRender }> = [
  {
    name: 'a picture',
    render: { input: { kind: 'file', path: SharpPicture.Scene }, steps: [] },
  },
  {
    name: 'a picture through steps',
    render: {
      input: { kind: 'file', path: SharpPicture.Scene },
      steps: [createSharpStep('flop'), createSharpStep('negate')],
    },
  },
  {
    name: 'a see-through picture',
    render: { input: { kind: 'file', path: SharpPicture.Cutout }, steps: [] },
  },
  {
    name: 'a layer on a picture',
    render: {
      input: { kind: 'file', path: SharpPicture.Scene },
      steps: [LAYER],
    },
  },
]

describe.each(enginesUnderTest())(
  'small pictures of the steps on $kind (decision 12 of the browser preview to-do)',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it.each(CASES)(
      '$name, inside 96 px, as Sharp makes it small',
      async ({ render }) => {
        const { picture, tiles } = await renderPicture(render)
        const small = thumbnailPicture(picture)
        const actual = await drawInRegions(
          await start(),
          small,
          tiles,
          THUMBNAIL_MAX_SIZE,
        )
        const expected = pixelsOf(
          await commands.sharpRender({
            ...render,
            preview: { width: actual.width, height: actual.height },
          }),
        )

        expect(Math.max(actual.width, actual.height)).toBe(THUMBNAIL_MAX_SIZE)
        const result = compareZoomedOut(actual, expected)
        expect(result, `${result.averageDifference} on average`).toMatchObject({
          sameSize: true,
          passes: true,
        })
      },
    )
  },
)

/** Reads a picture's pixels back as a 2D canvas holds them. */
async function pixelsOfUrl(url: string): Promise<Uint8ClampedArray> {
  const blob = await (await fetch(url)).blob()
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none' })
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('No 2D canvas.')
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return context.getImageData(0, 0, canvas.width, canvas.height).data
}

describe('a small picture as the step list shows it', () => {
  it('is a lossless PNG of the frame the engine drew, which the frame outlives', async () => {
    const opaque = [12, 200, 90, 255, 255, 0, 0, 255, 0, 0, 0, 0, 1, 2, 3, 255]
    const bitmap = await createImageBitmap(
      new ImageData(new Uint8ClampedArray(opaque), 2, 2),
    )

    const url = await bitmapUrl(bitmap)

    try {
      expect(url).toMatch(/^blob:/)
      expect((await (await fetch(url)).blob()).type).toBe('image/png')
      expect([...(await pixelsOfUrl(url))]).toEqual(opaque)
      expect(bitmap.width).toBe(2)
    } finally {
      URL.revokeObjectURL(url)
      bitmap.close()
    }
  })
})
