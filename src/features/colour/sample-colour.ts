import type { Rgba } from '@/features/colour/colour-value'
import type { EngineFrame } from '@/features/documents/document-render'
import { PictureSourceKind } from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'
import type { Area } from '@/features/render-engine/pictures/level-picture'
import { useBrowserPictureStore } from '@/store/browser-picture-store'

const OPAQUE_ENOUGH = 0

/** A point of a picture, as a share of its width and height. */
export interface Share {
  x: number
  y: number
}

interface Size {
  width: number
  height: number
}

/** The pixel of a picture of this size under a point given as a share of it, kept inside the picture. */
export function pixelAt(share: Share, size: Size): Share {
  return {
    x: Math.min(size.width - 1, Math.max(0, Math.floor(share.x * size.width))),
    y: Math.min(
      size.height - 1,
      Math.max(0, Math.floor(share.y * size.height)),
    ),
  }
}

/** The colour of one pixel of a decoded picture, opaque, or undefined where it is transparent or cannot be read. */
function colourAt(image: CanvasImageSource, at: Share): Rgba | undefined {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) return undefined
  context.drawImage(image, at.x, at.y, 1, 1, 0, 0, 1, 1)
  const [r = 0, g = 0, b = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data
  if (alpha <= OPAQUE_ENOUGH) return undefined
  return { r, g, b, alpha: 1 }
}

/**
 * The colour shown at a point of the picture at `url`, opaque (decision 18
 * of the painting to-do: the eyedropper samples the canvas as shown), or
 * undefined where the picture is transparent or cannot be read.
 */
export async function sampleColour(
  url: string,
  share: Share,
): Promise<Rgba | undefined> {
  const image = new Image()
  image.src = url
  await image.decode()
  return colourAt(
    image,
    pixelAt(share, { width: image.naturalWidth, height: image.naturalHeight }),
  )
}

function within(at: Share, area: Area): boolean {
  return (
    at.x >= area.left &&
    at.x < area.left + area.width &&
    at.y >= area.top &&
    at.y < area.top + area.height
  )
}

/** The pixel under the point in the sharpest tile drawn there, as a frame and a point in it. */
function tileUnder(
  frame: EngineFrame,
  share: Share,
): { bitmap: ImageBitmap; at: Share } | undefined {
  for (const level of [frame.detail, frame.overview]) {
    if (level === undefined) continue
    const at = pixelAt(share, level.drawn)
    for (const { key, area } of level.tiles) {
      const bitmap = frame.bitmaps.get(key)
      if (bitmap === undefined || !within(at, area)) continue
      return { bitmap, at: { x: at.x - area.left, y: at.y - area.top } }
    }
  }
  return undefined
}

/** The colour shown at a point of a picture from either source: a frame the browser engine drew is read from the pixels of the frame on screen, in the sharpest tile drawn there. */
export async function samplePicture(
  picture: PictureSource,
  share: Share,
): Promise<Rgba | undefined> {
  if (picture.kind === PictureSourceKind.Url)
    return sampleColour(picture.url, share)
  const frame = useBrowserPictureStore.getState().engineFrames[picture.of]
  const under = frame === undefined ? undefined : tileUnder(frame, share)
  return under === undefined ? undefined : colourAt(under.bitmap, under.at)
}
