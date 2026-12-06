import type { Mask } from '@/features/masks/mask'
import { MaskInputError, maskCoverage } from '@/features/masks/mask-coverage'
import type { MaskInputs, MaskPixels } from '@/features/masks/mask-coverage'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import type { Size } from '@/features/pipeline/layer-geometry'

import { renderPainting } from './paint-renderer.ts'
import type { PaintCheckpoints, PaintStroke } from './paint-renderer.ts'
import { decode } from './raw-pixels.ts'

/** Where the server finds what a mask reads. */
export interface MaskRenderOptions {
  /** The file of a library image, or undefined when it is gone. */
  imagePath: (sourceId: string) => Promise<string | undefined>
  /** The mask's painting's strokes, first to last, when it has one. */
  painting?: ReadonlyArray<PaintStroke>
  checkpoints?: PaintCheckpoints
}

async function decodedImages(
  mask: Mask,
  imagePath: MaskRenderOptions['imagePath'],
): Promise<Map<string, MaskPixels>> {
  const images = new Map<string, MaskPixels>()
  for (const step of mask.steps) {
    if (step.op !== 'image' || images.has(step.image.sourceId)) continue
    const file = await imagePath(step.image.sourceId)
    if (file === undefined)
      throw new MaskInputError(
        `The mask's image ${step.image.sourceId} is no longer available.`,
      )
    images.set(step.image.sourceId, await decode(file))
  }
  return images
}

/**
 * Draws a mask on the server (decision 9): its library images decoded and
 * its painting drawn by the painting renderer at `scale`, then the shared
 * mask code works out the greys, so the preview, the export, a workflow run
 * and the CLI, which all draw through here, get the same picture, and the
 * browser engines get it too from the same shared code.
 */
export async function renderMask(
  mask: Mask,
  space: Size,
  scale: PaintScale,
  box: Box,
  { imagePath, painting, checkpoints }: MaskRenderOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  const inputs: MaskInputs = { images: await decodedImages(mask, imagePath) }
  const painted = mask.steps.some((step) => step.op === 'painting')
  if (painted) {
    if (painting === undefined)
      throw new MaskInputError("The mask's painting was not given.")
    const raster = await renderPainting(painting, scale, { checkpoints })
    inputs.painting =
      raster === undefined
        ? { left: 0, top: 0, width: 0, height: 0, data: new Uint8Array() }
        : { left: raster.left, top: raster.top, ...raster.image }
  }
  return maskCoverage(mask, space, inputs, scale, box)
}
