import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { compareWithSharp } from '@/features/render-engine/parity'
import { RenderProgram } from '@/features/render-engine/programs'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type { Renderer } from '@/features/render-engine/renderer'
import {
  enginesUnderTest,
  startRenderer,
} from '@/features/render-engine/testing/browser/engines-under-test'
import {
  decodeWebp,
  pixelsOf,
} from '@/features/render-engine/testing/browser/sharp-reference'
import { SharpPicture } from '@/features/render-engine/testing/sharp-picture'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

/**
 * The parity check of decision 16 against Sharp, for what the engines draw
 * so far: a decoded picture copied through the engine, and a filled canvas.
 * Each step that gets a browser version adds its case here and to the
 * tool-snapshots spec.
 */
describe.each(enginesUnderTest())('parity with Sharp on $kind', (engine) => {
  it.each([SharpPicture.Scene, SharpPicture.Cutout])(
    'draws the %s picture as Sharp does',
    async (name) => {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      const reference = await commands.sharpPicture(name)
      const bitmap = await decodeWebp(reference.webp)
      const input = renderer.createTexture(bitmap)
      renderer.upload(input, { kind: PixelSourceKind.Bitmap, bitmap })
      bitmap.close()
      const output = renderer.createTexture(input)
      renderer.runPass({
        program: RenderProgram.Copy,
        inputs: [input],
        uniforms: [],
        output,
      })
      const result = compareWithSharp(
        await renderer.readPixels(output),
        pixelsOf(reference),
      )
      expect(result).toMatchObject({ sameSize: true, passes: true })
    },
  )

  it('fills a canvas as Sharp creates one', async () => {
    const renderer = await startRenderer(engine)
    renderers.push(renderer)
    const colour = [200, 120, 40, 180] as const
    const reference = await commands.sharpFill({
      width: 16,
      height: 8,
      rgba: colour,
    })
    const output = renderer.createTexture({ width: 16, height: 8 })
    renderer.runPass({
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: colour.map((channel) => channel / 255),
      output,
    })
    const result = compareWithSharp(
      await renderer.readPixels(output),
      pixelsOf(reference),
    )
    expect(result).toMatchObject({ sameSize: true, passes: true })
  })
})
