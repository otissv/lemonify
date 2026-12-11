import sharp from 'sharp'

import type { PlanDepthBlur } from '@/features/pipeline/plan/plan-steps'
import {
  levelSigmas,
  mixBlurLevels,
} from '@/features/portrait-focus/portrait-focus'

import { fromRaw } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'

/** Sharp's smallest Gaussian sigma; anything less is drawn as the sharp picture. */
const MIN_SIGMA = 0.3

/** The saved depth as one grey per pixel of the picture, stretched to fit it when the picture's size changed since (AI tools decision 30). */
async function depthOver(file: string, picture: RawImage): Promise<Uint8Array> {
  const data = await sharp(file)
    .extractChannel(0)
    .resize(picture.width, picture.height, { fit: 'fill' })
    .raw()
    .toBuffer()
  return new Uint8Array(data)
}

async function blurredAt(
  picture: RawImage,
  sigma: number,
): Promise<Uint8Array> {
  if (sigma < MIN_SIGMA) return new Uint8Array(picture.data)
  const data = await fromRaw(picture).blur(sigma).raw().toBuffer()
  return new Uint8Array(data)
}

/**
 * The picture blurred by depth (AI tools decision 26): made at each blur
 * level, then each pixel blends the two levels its depth calls for. The
 * model never runs here; the depth is the one saved in the step.
 */
export async function depthBlurred(
  picture: RawImage,
  step: PlanDepthBlur,
): Promise<RawImage> {
  const depth = await depthOver(step.depth, picture)
  const sigmas = levelSigmas(
    Math.max(picture.width, picture.height),
    step.settings.strength,
  )
  const levels = await Promise.all(
    sigmas.map((sigma) => blurredAt(picture, sigma)),
  )
  const mixed = mixBlurLevels(levels, depth, step.settings)
  return { ...picture, data: Buffer.from(mixed) }
}
