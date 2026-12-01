import { z } from 'zod'

import type { RenderEngineKind } from '@/features/render-engine/engine-kind'
import type { RenderProgram } from '@/features/render-engine/programs'

export const TextureSizeSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
})

export type TextureSize = z.infer<typeof TextureSizeSchema>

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

/** A picture on the GPU, by the id its renderer gave it. */
export interface RendererTexture extends TextureSize {
  readonly id: number
}

/** One draw of a program into a texture. */
export interface PassDraw {
  program: RenderProgram
  inputs: ReadonlyArray<RendererTexture>
  uniforms: ReadonlyArray<number>
  output: RendererTexture
}

/**
 * What each engine implements, and all the core knows of one: textures, one
 * pass of a program, reading pixels back and presenting a picture. Each
 * engine keeps its own shaders, buffers and calls behind it (decision 1).
 * Textures are 8-bit RGBA with alpha not premultiplied.
 */
export interface Renderer {
  readonly kind: RenderEngineKind
  /** The longest side of a texture this GPU holds. */
  readonly maxTextureSize: number
  createTexture(size: TextureSize): RendererTexture
  destroyTexture(texture: RendererTexture): void
  upload(texture: RendererTexture, source: PixelSource): void
  runPass(pass: PassDraw): void
  readPixels(texture: RendererTexture): Promise<Pixels>
  /** Draws the texture on the engine's canvas, at its size, and hands the frame over. */
  present(texture: RendererTexture): ImageBitmap
  /** Called once when the device or context is lost without being destroyed. Returns the way to stop listening. */
  onLost(listener: () => void): () => void
  /** Frees the device or context and everything on it. It is not reported as a loss. */
  destroy(): void
}

/** Makes one engine's renderer, or undefined where that engine does not start. */
export interface RendererFactory {
  readonly kind: RenderEngineKind
  create(): Promise<Renderer | undefined>
}
