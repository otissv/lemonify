import { z } from 'zod'

import type { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { PROGRAM_LAYOUTS } from '@/features/render-engine/programs'
import type { RenderProgram } from '@/features/render-engine/programs'
import { RenderEngineError } from '@/features/render-engine/render-engine-errors'

export const TextureSizeSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
})

export type TextureSize = z.infer<typeof TextureSizeSchema>

/** A rectangle of a texture, in its pixels, from its top left corner. */
export const TextureRegionSchema = z.object({
  left: z.number().int().nonnegative(),
  top: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
})

export type TextureRegion = z.infer<typeof TextureRegionSchema>

/** RGBA rows, top row first, alpha not premultiplied, as Sharp's raw pixels are. */
export const PixelsSchema = TextureSizeSchema.extend({
  data: z.custom<Uint8Array<ArrayBuffer>>(
    (value) =>
      value instanceof Uint8Array && value.buffer instanceof ArrayBuffer,
    'Not bytes in an ArrayBuffer.',
  ),
})

export type Pixels = z.infer<typeof PixelsSchema>

export const PixelSourceKind = {
  /** A decoded image, as from a preview copy (decision 4). */
  Bitmap: 'bitmap',
  Pixels: 'pixels',
} as const

const BitmapSchema = z.custom<ImageBitmap>(
  (value) => typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap,
  'Not an ImageBitmap.',
)

export const PixelSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal(PixelSourceKind.Bitmap), bitmap: BitmapSchema }),
  z.object({ kind: z.literal(PixelSourceKind.Pixels), pixels: PixelsSchema }),
])

export type PixelSource = z.infer<typeof PixelSourceSchema>

/** How a texture holds its pixels. */
export const TextureFormat = {
  /** 8-bit RGBA: every picture, as Sharp keeps its pixels. */
  Rgba8: 'rgba8',
  /** 32-bit float RGBA: colour a stroke keeps unrounded between its steps, as libvips' composite and the server's smudge keep it. Never uploaded or read back. */
  Rgba32Float: 'rgba32float',
} as const

export type TextureFormat = (typeof TextureFormat)[keyof typeof TextureFormat]

/** A picture on the GPU, by the id its renderer gave it. */
export interface RendererTexture extends TextureSize {
  readonly id: number
  readonly format: TextureFormat
}

/** How a pass's colour is put on what the output already holds. */
export const PassBlend = {
  /** The pass's colour replaces the output's. */
  Replace: 'replace',
  /** The pass's premultiplied colour goes over the output's, as a GPU blends. */
  Over: 'over',
} as const

export type PassBlend = (typeof PassBlend)[keyof typeof PassBlend]

/** One draw of a program into a texture. */
export interface PassDraw {
  program: RenderProgram
  inputs: ReadonlyArray<RendererTexture>
  uniforms: ReadonlyArray<number>
  output: RendererTexture
  /** Draws only this part of the output; the rest keeps what it held. The whole output when absent, which is cleared first. */
  region?: TextureRegion
  /** Replace when absent. Any other blend keeps what the output held under it. */
  blend?: PassBlend
  /** For a program drawn once per instance (`ProgramLayout.instance`), and only for one: the numbers of each instance, one after another. */
  instances?: Float32Array<ArrayBuffer>
}

/** How many instances a pass draws, or undefined for a program drawn once over its output; a RenderEngineError when the pass and its program disagree. */
export function passInstances(pass: PassDraw): number | undefined {
  const perInstance = PROGRAM_LAYOUTS[pass.program].instance
  if (perInstance === undefined) {
    if (pass.instances !== undefined) {
      throw new RenderEngineError(`${pass.program} is not drawn per instance.`)
    }
    return undefined
  }
  if (
    pass.instances === undefined ||
    pass.instances.length % perInstance !== 0
  ) {
    throw new RenderEngineError(
      `${pass.program} needs ${perInstance} numbers for each instance.`,
    )
  }
  return pass.instances.length / perInstance
}

/** Refuses what only an 8-bit texture can do, such as an upload or a read back. */
export function checkEightBit(texture: RendererTexture, what: string): void {
  if (texture.format !== TextureFormat.Rgba8) {
    throw new RenderEngineError(`Only an 8-bit texture can be ${what}.`)
  }
}

/** Refuses a copy between textures of different formats. */
export function checkSameFormat(
  from: RendererTexture,
  to: RendererTexture,
): void {
  if (from.format !== to.format) {
    throw new RenderEngineError(
      `A ${from.format} texture cannot be copied into a ${to.format} one.`,
    )
  }
}

/** A texture shown on the engine's canvas, its top left corner `left` and `top` pixels from the canvas's. */
export interface ShownPicture {
  texture: RendererTexture
  left: number
  top: number
}

/**
 * Gives the canvas an engine draws on when the page has one for it, moved
 * to where the engine runs; undefined when it has none, and the engine
 * makes its own. It is asked only once the engine is about to take the
 * canvas, since a canvas serves one engine only.
 */
export type CanvasSource = () => Promise<OffscreenCanvas | undefined>

/**
 * What each engine implements, and all the core knows of one: textures, one
 * pass of a program, reading pixels back and presenting a picture. Each
 * engine keeps its own shaders, buffers and calls behind it (decision 1).
 * Textures are 8-bit RGBA, with alpha not premultiplied unless a program
 * says it works on premultiplied colour, as Sharp keeps it inside one
 * pipeline; a stroke keeps its colour in float textures between its steps. Work is done in the order it is asked for; an engine may hold it
 * back and send it to the GPU together, but always before pixels are read or
 * a frame is presented.
 */
export interface Renderer {
  readonly kind: RenderEngineKind
  /** The longest side of a texture this GPU holds. */
  readonly maxTextureSize: number
  /** An 8-bit texture unless `format` says otherwise; a RenderEngineError where the GPU cannot draw into that format. */
  createTexture(size: TextureSize, format?: TextureFormat): RendererTexture
  destroyTexture(texture: RendererTexture): void
  upload(texture: RendererTexture, source: PixelSource): void
  runPass(pass: PassDraw): void
  /**
   * Readies a program before its first pass, as its layout says it is drawn
   * (`PROGRAM_LAYOUTS`), so that pass does not wait for its shader to be
   * compiled: that took the first frame of the first stroke half a second
   * in a browser that had not compiled it before.
   */
  prepare(program: RenderProgram): void
  /** Copies part of one texture into another of the same format, its top left corner at `at`. */
  copyRegion(
    from: RendererTexture,
    region: TextureRegion,
    to: RendererTexture,
    at: { left: number; top: number },
  ): void
  /** The pixels of an 8-bit texture. */
  readPixels(texture: RendererTexture): Promise<Pixels>
  /**
   * Draws the textures on the engine's canvas, which only grows (decision
   * 38), side by side, reads the canvas back once for as many as fit on it
   * (`presentLayout`), and hands over a frame of each, the texture's size,
   * in the order given. The canvas is read before this returns, so presents
   * can follow one another without waiting.
   */
  present(textures: ReadonlyArray<RendererTexture>): Promise<ImageBitmap[]>
  /**
   * Draws the pictures on the engine's canvas for the page to show, each at
   * its place from the canvas's top left corner, and nothing else: the rest
   * of the canvas is see-through. The canvas is grown to hold a surface of
   * `size` and the room presents are read in, so a present after it does
   * not resize it, and is never shrunk (decision 38). Gives the canvas's
   * size. A TextureSizeError when `size` is more than the GPU holds.
   */
  show(size: TextureSize, pictures: ReadonlyArray<ShownPicture>): TextureSize
  /** Called once when the device or context is lost without being destroyed. Returns the way to stop listening. */
  onLost(listener: () => void): () => void
  /** Frees the device or context and everything on it. It is not reported as a loss. */
  destroy(): void
}

/** Makes one engine's renderer, or undefined where that engine does not start. */
export interface RendererFactory {
  readonly kind: RenderEngineKind
  /** The engine draws on the canvas `canvas` gives, or on one of its own. */
  create(canvas?: CanvasSource): Promise<Renderer | undefined>
}
