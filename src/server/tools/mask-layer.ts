import type { PlanMask } from '@/features/pipeline/plan/plan-steps'
import { BYTE_MAX } from '@/lib/numbers'

import { renderMask } from './mask-renderer.ts'
import type { PaintCheckpoints } from './paint-renderer.ts'
import { CHANNELS } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'

const ALPHA = 3

/**
 * The picture with a mask layer applied (decision 2 of the masks to-do):
 * transparent where the mask is black, as it was where white, partly where
 * grey. The mask lies over the canvas and is stretched over the picture
 * when steps before it changed its size. A pixel it hides wholly is left
 * transparent black, as the browser engines leave it, mixing with colour
 * multiplied by alpha. A new picture; `picture` is kept.
 */
export async function maskedPicture(
  picture: RawImage,
  step: PlanMask,
  checkpoints: PaintCheckpoints | undefined,
): Promise<RawImage> {
  const { width, height } = picture
  const coverage = await renderMask(
    step.mask,
    step.space,
    { x: width / step.space.width, y: height / step.space.height },
    { left: 0, top: 0, right: width, bottom: height },
    {
      imagePath: async (sourceId) => step.images[sourceId],
      ...(step.painting === undefined ? {} : { painting: step.painting }),
      ...(checkpoints === undefined ? {} : { checkpoints }),
    },
  )
  const data = Buffer.from(picture.data)
  for (let index = 0; index < coverage.length; index += 1) {
    const start = index * CHANNELS
    const alpha = Math.round(
      ((data[start + ALPHA] ?? 0) * (coverage[index] ?? 0)) / BYTE_MAX,
    )
    data[start + ALPHA] = alpha
    if (alpha === 0) data.fill(0, start, start + ALPHA)
  }
  return { data, width, height }
}
