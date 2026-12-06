import sharp from 'sharp'

import { layerFrame } from '@/features/painting/layer-space'
import type { Size } from '@/features/pipeline/layer-geometry'
import type { PlanStepMask } from '@/features/pipeline/plan/plan-steps'
import { BYTE_MAX } from '@/lib/numbers'

import { renderMask } from './mask-renderer.ts'
import type { PaintCheckpoints } from './paint-renderer.ts'
import { CHANNELS, fromRaw, toRaw } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'

const ALPHA = 3
const COLOURS = 3

/** The picture before a step at the size the step left it, so the two can be mixed pixel for pixel. */
async function sizedLike(picture: RawImage, size: Size): Promise<RawImage> {
  if (picture.width === size.width && picture.height === size.height)
    return picture
  return toRaw(
    fromRaw(picture).resize({
      width: size.width,
      height: size.height,
      fit: 'fill',
    }),
  )
}

/** Writes `before` moved toward `after` by `share` at pixel `start`, in premultiplied colour as the browser engines mix, transparent black where nothing is left. */
function mixPixel(
  data: Buffer,
  before: Buffer,
  after: Buffer,
  start: number,
  share: number,
): void {
  const wasAlpha = before[start + ALPHA] ?? 0
  const nowAlpha = after[start + ALPHA] ?? 0
  const alpha = wasAlpha + (nowAlpha - wasAlpha) * share
  const rounded = Math.round(alpha)
  data[start + ALPHA] = rounded
  if (rounded === 0) {
    data.fill(0, start, start + ALPHA)
    return
  }
  for (let channel = 0; channel < COLOURS; channel += 1) {
    const was = ((before[start + channel] ?? 0) * wasAlpha) / BYTE_MAX
    const now = ((after[start + channel] ?? 0) * nowAlpha) / BYTE_MAX
    const mixed = was + (now - was) * share
    data[start + channel] = Math.min(
      BYTE_MAX,
      Math.round((mixed * BYTE_MAX) / alpha),
    )
  }
}

/**
 * The picture a step made, shown only where its own mask shows (masks
 * decisions 3, 5 and 7): the picture before the step where the mask is
 * black, the step's result where it is white, mixed between where grey.
 * The mask lies over the canvas, stretched over the picture when steps
 * changed its size; when it follows a layer (`mask.placement`), it moves,
 * scales and turns with that layer, whose image is `layerImage` in size
 * (undefined for a layer the size of the canvas). A new picture.
 */
export async function maskedResult(
  before: RawImage,
  after: RawImage,
  mask: PlanStepMask,
  layerImage: Size | undefined,
  checkpoints: PaintCheckpoints | undefined,
): Promise<RawImage> {
  const { width, height } = after
  const was = await sizedLike(before, after)
  const frame =
    mask.placement === undefined
      ? undefined
      : layerFrame(mask.canvas, layerImage, mask.placement)
  const coverage = await renderMask(
    mask.mask,
    mask.canvas,
    { x: width / mask.canvas.width, y: height / mask.canvas.height },
    { left: 0, top: 0, right: width, bottom: height },
    {
      imagePath: async (sourceId) => mask.images[sourceId],
      ...(mask.painting === undefined ? {} : { painting: mask.painting }),
      ...(checkpoints === undefined ? {} : { checkpoints }),
      ...(frame === undefined ? {} : { frame }),
    },
  )
  const data = Buffer.from(after.data)
  for (let index = 0; index < coverage.length; index += 1) {
    const share = (coverage[index] ?? 0) / BYTE_MAX
    if (share === 1) continue
    mixPixel(data, was.data, after.data, index * CHANNELS, share)
  }
  return { data, width, height }
}

/** The size of a layer's image as it is drawn, turned the way its camera says. */
export async function layerImageSize(file: string): Promise<Size> {
  const { width, height, orientation } = await sharp(file).metadata()
  const SIDEWAYS = 5
  return (orientation ?? 1) >= SIDEWAYS
    ? { width: height, height: width }
    : { width, height }
}
