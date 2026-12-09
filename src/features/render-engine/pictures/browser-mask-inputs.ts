import { appliedMaskScale } from '@/features/masks/applied-mask'
import { loadedMasks } from '@/features/masks/mask'
import type { Mask, MaskStep } from '@/features/masks/mask'
import type {
  MaskInputs,
  MaskPainting,
  MaskPixels,
} from '@/features/masks/mask-coverage'
import type { LoadedMaskInputs } from '@/features/painting/selection-coverage'
import type { AppliedMask, Stroke } from '@/features/painting/stroke'
import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'
import { growthOf } from '@/features/painting/stroke-growth'
import { livePainting } from '@/features/render-engine/pictures/live-painting'
import {
  markOf,
  markPainting,
} from '@/features/render-engine/pictures/painting-changes'
import type { PaintScale } from '@/features/painting/stroke-geometry'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import {
  NOTHING_PAINTED,
  paintingRaster,
} from '@/features/render-engine/pictures/painting-raster'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'

/** A mask's library image as the browser decoded it from its preview copy, by where the plan says it is read. */
export type MaskImageRead = (path: string) => MaskPixels

/** How many paintings drawn up to the end of a group the browser keeps, the oldest forgotten first. */
const KEPT_GROUPS = 64

function scaleKey(scale: PaintScale): string {
  return `${scale.x}:${scale.y}`
}

/**
 * Paintings drawn up to the end of a group of strokes, by the digest of the
 * group's last stroke and the scale, so a stroke added to a painting draws
 * only the strokes after the last whole group (as the server's checkpoints
 * and the engines' cache keep them): a stroke being painted on a mask is
 * drawn again with the few before it, not the whole painting.
 */
class GroupRasters {
  readonly #kept = new Map<string, MaskPainting>()

  get(key: string): MaskPainting | undefined {
    const found = this.#kept.get(key)
    if (found === undefined) return undefined
    this.#kept.delete(key)
    this.#kept.set(key, found)
    return found
  }

  set(key: string, painting: MaskPainting): void {
    this.#kept.delete(key)
    this.#kept.set(key, painting)
    for (const oldest of this.#kept.keys()) {
      if (this.#kept.size <= KEPT_GROUPS) break
      this.#kept.delete(oldest)
    }
  }
}

const GROUPS = new GroupRasters()

function strokesOf(
  painting: ReadonlyArray<PaintStroke>,
  from: number,
  to: number,
): Stroke[] {
  const strokes: Stroke[] = []
  for (const { stroke } of painting.slice(from, to)) strokes.push(stroke)
  return strokes
}

/** How many paintings drawn whole the browser keeps, by the digest of their last stroke and the scale, so the regions of one drawing share one; the least lately used is forgotten first, so the paintings each drawing reads stay while a stroke being drawn adds one at every move. */
const KEPT_PAINTINGS = 16

const PAINTINGS = new Map<string, MaskPainting>()

/**
 * A mask's painting drawn at `scale`, from the last whole group of its
 * strokes the browser keeps, worked out once for every region drawn of it.
 * A stroke being drawn last on it is drawn where it changed since the last
 * move only (`livePainting`).
 */
export function paintingAt(
  painting: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
): MaskPainting {
  const last = painting.at(-1)
  if (last === undefined) return NOTHING_PAINTED
  const name = `${last.digest}@${scaleKey(scale)}`
  const known = PAINTINGS.get(name)
  if (known !== undefined) {
    PAINTINGS.delete(name)
    PAINTINGS.set(name, known)
    return known
  }
  const growth = growthOf(last.stroke)
  const drawn =
    growth === undefined
      ? drawnPainting(painting, scale)
      : livePaintingAt(painting.slice(0, -1), last.stroke, growth.line, scale)
  if (markOf(drawn) === undefined)
    markPainting(drawn, { serial: 0, name: last.digest })
  PAINTINGS.set(name, drawn)
  for (const oldest of PAINTINGS.keys()) {
    if (PAINTINGS.size <= KEPT_PAINTINGS) break
    PAINTINGS.delete(oldest)
  }
  return drawn
}

function livePaintingAt(
  saved: ReadonlyArray<PaintStroke>,
  live: Stroke,
  line: object,
  scale: PaintScale,
): MaskPainting {
  const whole = Math.floor(saved.length / CHECKPOINT_EVERY) * CHECKPOINT_EVERY
  const start = drawnPainting(saved.slice(0, whole), scale)
  return livePainting(
    strokesOf(saved, whole, saved.length),
    live,
    line,
    scale,
    start,
    saved.at(-1)?.digest ?? '',
  )
}

/** A painting with no stroke being drawn on it, from the last whole group of its strokes the browser keeps. */
function drawnPainting(
  painting: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
): MaskPainting {
  const whole =
    Math.floor(painting.length / CHECKPOINT_EVERY) * CHECKPOINT_EVERY
  let start = NOTHING_PAINTED
  let done = 0
  for (let end = whole; end > 0; end -= CHECKPOINT_EVERY) {
    const last = painting[end - 1]
    const kept =
      last === undefined
        ? undefined
        : GROUPS.get(`${last.digest}@${scaleKey(scale)}`)
    if (kept !== undefined) {
      start = kept
      done = end
      break
    }
  }
  for (
    let end = done + CHECKPOINT_EVERY;
    end <= whole;
    end += CHECKPOINT_EVERY
  ) {
    start = paintingRaster(strokesOf(painting, done, end), scale, start)
    done = end
    const last = painting[end - 1]
    if (last !== undefined)
      GROUPS.set(`${last.digest}@${scaleKey(scale)}`, start)
  }
  return done === painting.length
    ? start
    : paintingRaster(strokesOf(painting, done, painting.length), scale, start)
}

/** What the browser reads for a mask's steps: its images and the masks loaded in them. */
interface Reads {
  images: Readonly<Record<string, string>>
  read: MaskImageRead
}

function imagesOf(
  steps: ReadonlyArray<MaskStep>,
  reads: Reads,
): Map<string, MaskPixels> {
  const images = new Map<string, MaskPixels>()
  for (const step of steps) {
    if (step.op !== 'image' || images.has(step.image.sourceId)) continue
    const path = reads.images[step.image.sourceId]
    if (path === undefined)
      throw new RenderPlanError(
        `The mask's image ${step.image.sourceId} is not known.`,
      )
    images.set(step.image.sourceId, reads.read(path))
  }
  return images
}

/** Loaded masks' paintings drawn at a scale, kept with the loaded mask they belong to. */
const LOADED_PAINTINGS = new WeakMap<AppliedMask, Map<string, MaskPainting>>()

function loadedPainting(loaded: AppliedMask, scale: PaintScale): MaskPainting {
  const known = LOADED_PAINTINGS.get(loaded) ?? new Map<string, MaskPainting>()
  LOADED_PAINTINGS.set(loaded, known)
  const key = scaleKey(scale)
  const found = known.get(key)
  if (found !== undefined) return found
  const drawn = paintingRaster(loaded.painting ?? [], scale)
  known.set(key, drawn)
  return drawn
}

function loadedInputs(reads: Reads): LoadedMaskInputs {
  const resolve: LoadedMaskInputs = (loaded, scale) => {
    const inputs: MaskInputs = {
      images: imagesOf(loaded.mask.steps, reads),
      loaded: resolve,
    }
    if (loaded.mask.steps.some((step) => step.op === 'painting'))
      inputs.painting = loadedPainting(loaded, appliedMaskScale(loaded, scale))
    return inputs
  }
  return resolve
}

/** What a mask reads besides itself, for its drawing's key: where each image is read from and the digest of its painting's last stroke, which names everything painted up to it. */
export function maskReadsName(
  images: Readonly<Record<string, string>>,
  painting: ReadonlyArray<PaintStroke> | undefined,
): string {
  return JSON.stringify([images, painting?.at(-1)?.digest ?? null])
}

/**
 * What a mask reads besides itself, worked out in the browser (masks
 * decisions 9 and 23), as the server works it out for the shared mask code:
 * each image part's library image as `read` decoded it, its painting drawn
 * at `paintingScale`, and the same for every mask loaded in it as a
 * selection. So a mask with images or a painting is drawn in the browser
 * like any other, and changes on the canvas as it is edited.
 */
export function browserMaskInputs(
  mask: Mask,
  images: Readonly<Record<string, string>>,
  painting: ReadonlyArray<PaintStroke> | undefined,
  paintingScale: PaintScale,
  read: MaskImageRead,
): MaskInputs {
  const reads: Reads = { images, read }
  const inputs: MaskInputs = { images: imagesOf(mask.steps, reads) }
  if (loadedMasks(mask.steps).length > 0) inputs.loaded = loadedInputs(reads)
  if (mask.steps.some((step) => step.op === 'painting'))
    inputs.painting = paintingAt(painting ?? [], paintingScale)
  return inputs
}
