import sharp from 'sharp'

import type { SampledStroke } from '@/features/painting/sampled-strokes'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'

import { ALPHA } from './dab-pixels.ts'
import { CHANNELS } from './raw-pixels.ts'
import { strokeSvg } from './stroke-svg.ts'

const WHITE = '#ffffff'

/**
 * How much a clone or heal stroke covers each pixel of `box`, from 0 to 255:
 * the alpha a paint stroke with the same brush lays on nothing, so its dabs,
 * flow, opacity and clip are drawn exactly as paint draws them.
 */
export async function strokeCoverage(
  stroke: SampledStroke,
  box: Box,
  scale: PaintScale,
): Promise<Uint8Array> {
  const width = box.right - box.left
  const height = box.bottom - box.top
  const svg = strokeSvg(
    {
      tool: 'paint',
      colour: WHITE,
      id: stroke.id,
      brush: stroke.brush,
      points: stroke.points,
      clip: stroke.clip,
    },
    box,
    scale,
  )
  const pixels = await sharp({
    create: {
      width,
      height,
      channels: CHANNELS,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: Buffer.from(svg), left: 0, top: 0 }])
    .raw()
    .toBuffer()
  const coverage = new Uint8Array(width * height)
  for (let index = 0; index < coverage.length; index += 1) {
    coverage[index] = pixels[index * CHANNELS + ALPHA] ?? 0
  }
  return coverage
}
