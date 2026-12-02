import { commands } from 'vitest/browser'

import '@/features/render-engine/testing/browser/browser-commands'
import type {
  LeveledPicture,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import {
  tiledImage,
  tileKey,
} from '@/features/render-engine/pictures/tiled-image'
import { RenderCache } from '@/features/render-engine/render-cache'
import { BYTES_PER_PIXEL } from '@/features/render-engine/render-engine-limits'
import { executeRender } from '@/features/render-engine/render-executor'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  ImageNode,
  RenderNode,
} from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type { Pixels, Renderer } from '@/features/render-engine/renderer'
import type {
  SharpPicture,
  SharpPixels,
} from '@/features/render-engine/testing/sharp-picture'
import { TexturePool } from '@/features/render-engine/texture-pool'
import { pyramidLevels } from '@/lib/images/tile-pyramid'

function fromBase64(encoded: string): Uint8Array<ArrayBuffer> {
  const binary = atob(encoded)
  const bytes = new Uint8Array(binary.length)
  for (let at = 0; at < binary.length; at += 1)
    bytes[at] = binary.charCodeAt(at)
  return bytes
}

/** Pixels Sharp made, as the engines read them back. */
export function pixelsOf(sharp: SharpPixels): Pixels {
  return {
    width: sharp.width,
    height: sharp.height,
    data: fromBase64(sharp.raw),
  }
}

/** Decodes a lossless WebP the way the engines decode preview copies (decision 4). */
export async function decodeWebp(webp: string): Promise<ImageBitmap> {
  const blob = new Blob([fromBase64(webp)], { type: 'image/webp' })
  return createImageBitmap(blob, {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
}

/** A test picture as the browser draws from it: a tile pyramid of one tile, and that tile with its pixels. */
export interface TestImage {
  picture: LeveledPicture
  tile: ImageNode
}

/** A test picture as the browser gets it: its one tile decoded as a preview copy's are, keyed as the picture's tile pyramid keys it. */
export async function testImage(name: SharpPicture): Promise<TestImage> {
  const reference = await commands.sharpPicture(name)
  const bitmap = await decodeWebp(reference.webp)
  const size = { width: bitmap.width, height: bitmap.height }
  if (pyramidLevels(size).length !== 1) {
    throw new Error(`The test picture ${name} is more than one tile.`)
  }
  return {
    picture: tiledImage({ key: name, size }),
    tile: {
      kind: RenderNodeKind.Image,
      key: tileKey(name, { level: 0, column: 0, row: 0 }),
      source: { kind: PixelSourceKind.Bitmap, bitmap },
    },
  }
}

/** Each node once, as the plan's graph builder sends them, with the images' pixels. */
function withSources(
  nodes: ReadonlyArray<RenderNode>,
  images: ReadonlyMap<string, ImageNode>,
): RenderNode[] {
  const byKey = new Map<string, RenderNode>()
  for (const node of nodes) {
    if (byKey.has(node.key)) continue
    byKey.set(
      node.key,
      node.kind === RenderNodeKind.Image
        ? (images.get(node.key) ?? node)
        : node,
    )
  }
  return [...byKey.values()]
}

/**
 * Draws the picture on the engine region by region, as the canvas draws its
 * tiles, each region a render of its own on one cache as the render worker
 * keeps, and puts the regions together. Closes the images' bitmaps.
 */
export async function drawInRegions(
  renderer: Renderer,
  picture: LevelPicture,
  images: ReadonlyArray<ImageNode>,
  side: number,
): Promise<Pixels> {
  const pool = new TexturePool(renderer)
  const cache = new RenderCache(pool)
  pool.setEvictor(cache)
  const byKey = new Map(images.map((image) => [image.key, image]))
  const { width, height } = picture.drawn
  const data = new Uint8Array(width * height * BYTES_PER_PIXEL)
  try {
    for (let top = 0; top < height; top += side) {
      for (let left = 0; left < width; left += side) {
        const area = {
          left,
          top,
          width: Math.min(side, width - left),
          height: Math.min(side, height - top),
        }
        const region = picture.region(area)
        const texture = executeRender(
          {
            nodes: withSources(region.nodes, byKey),
            targets: [region.drawn.key],
          },
          { renderer, pool, cache },
        ).get(region.drawn.key)
        if (texture === undefined) throw new Error('The region was not drawn.')
        const pixels = await renderer.readPixels(texture)
        for (let row = 0; row < area.height; row += 1) {
          data.set(
            pixels.data.subarray(
              row * area.width * BYTES_PER_PIXEL,
              (row + 1) * area.width * BYTES_PER_PIXEL,
            ),
            ((top + row) * width + left) * BYTES_PER_PIXEL,
          )
        }
      }
    }
    return { width, height, data }
  } finally {
    for (const image of images) {
      if (image.source?.kind === PixelSourceKind.Bitmap)
        image.source.bitmap.close()
    }
  }
}
