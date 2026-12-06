import { appliedMaskScale } from '@/features/masks/applied-mask'
import { loadedMasks, stepsSourceIds } from '@/features/masks/mask'
import type { MaskStep } from '@/features/masks/mask'
import { MaskInputError } from '@/features/masks/mask-coverage'
import type { MaskInputs, MaskPixels } from '@/features/masks/mask-coverage'
import type { LoadedMaskInputs } from '@/features/painting/selection-coverage'
import type { AppliedMask, PlainStroke } from '@/features/painting/stroke'
import type { PaintScale } from '@/features/painting/stroke-geometry'

import { renderPainting } from './paint-renderer.ts'
import type { PaintStroke } from './paint-renderer.ts'
import { decode } from './raw-pixels.ts'

/** The file of a library image, or undefined when it is gone. */
export type ImagePath = (sourceId: string) => string | undefined

const NOTHING_READ: MaskInputs = { images: new Map() }

function scaleKey(scale: PaintScale): string {
  return `${scale.x}:${scale.y}`
}

/** Works out everything the loaded masks read, ahead of the coverage, which cannot wait. */
class LoadedReads {
  readonly #imagePath: ImagePath
  readonly #images = new Map<string, MaskPixels>()
  readonly #found = new Map<AppliedMask, Map<string, MaskInputs>>()

  constructor(imagePath: ImagePath) {
    this.#imagePath = imagePath
  }

  readonly resolve: LoadedMaskInputs = (loaded, scale) => {
    const found = this.#found.get(loaded)?.get(scaleKey(scale))
    if (found === undefined)
      throw new MaskInputError('A mask loaded as a selection was not read.')
    return found
  }

  async walk(steps: ReadonlyArray<MaskStep>, scale: PaintScale): Promise<void> {
    for (const loaded of loadedMasks(steps)) {
      const at = appliedMaskScale(loaded, scale)
      const known = this.#found.get(loaded) ?? new Map<string, MaskInputs>()
      this.#found.set(loaded, known)
      if (known.has(scaleKey(at))) continue
      known.set(scaleKey(at), await this.#inputs(loaded, at))
      await this.walk(loaded.mask.steps, at)
    }
  }

  async #inputs(loaded: AppliedMask, scale: PaintScale): Promise<MaskInputs> {
    const images = new Map<string, MaskPixels>()
    for (const step of loaded.mask.steps)
      if (step.op === 'image')
        images.set(step.image.sourceId, await this.#image(step.image.sourceId))
    const inputs: MaskInputs = { images, loaded: this.resolve }
    if (!loaded.mask.steps.some((step) => step.op === 'painting')) return inputs
    const strokes: PaintStroke[] = []
    for (const stroke of loaded.painting ?? [])
      strokes.push({ stroke, digest: '', maskImages: this.#paths(stroke) })
    const raster = await renderPainting(strokes, scale)
    inputs.painting =
      raster === undefined
        ? { left: 0, top: 0, width: 0, height: 0, data: new Uint8Array() }
        : { left: raster.left, top: raster.top, ...raster.image }
    return inputs
  }

  async #image(sourceId: string): Promise<MaskPixels> {
    const known = this.#images.get(sourceId)
    if (known !== undefined) return known
    const file = this.#imagePath(sourceId)
    if (file === undefined)
      throw new MaskInputError(
        `The mask's image ${sourceId} is no longer available.`,
      )
    const pixels = await decode(file)
    this.#images.set(sourceId, pixels)
    return pixels
  }

  #paths(stroke: PlainStroke): Record<string, string> {
    const paths: Record<string, string> = {}
    for (const id of stepsSourceIds(stroke.selection?.steps ?? [])) {
      const file = this.#imagePath(id)
      if (file !== undefined) paths[id] = file
    }
    return paths
  }
}

/**
 * What every mask loaded as a selection in `steps` reads (masks decision
 * 16), worked out on the server before the coverage is: each one's library
 * images decoded and its painting drawn at the scale the shared coverage
 * code asks for it, through masks loaded inside it too. Steps that load no
 * mask read nothing.
 */
export async function loadedMaskInputs(
  steps: ReadonlyArray<MaskStep>,
  scale: PaintScale,
  imagePath: ImagePath,
): Promise<LoadedMaskInputs> {
  if (loadedMasks(steps).length === 0) return () => NOTHING_READ
  const reads = new LoadedReads(imagePath)
  await reads.walk(steps, scale)
  return reads.resolve
}
