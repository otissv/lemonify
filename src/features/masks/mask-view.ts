import type { Mask } from '@/features/masks/mask'
import { selectionOf } from '@/features/painting/selection'
import type { Selection } from '@/features/painting/selection'
import {
  NO_LOADED_INPUTS,
  selectionCoverage,
} from '@/features/painting/selection-coverage'
import type { LoadedMaskInputs } from '@/features/painting/selection-coverage'
import {
  clipBox,
  selectionOutlineScale,
} from '@/features/painting/selection-outline'
import type { Stroke } from '@/features/painting/stroke'
import type { Box } from '@/features/painting/stroke-geometry'
import type { Size } from '@/features/pipeline/layer-geometry'
import { maskCoverage, maskReach } from '@/features/masks/mask-coverage'
import type { PlannedMask } from '@/features/pipeline/plan/planned-mask'
import { browserMaskInputs } from '@/features/render-engine/pictures/browser-mask-inputs'
import type { MaskImageRead } from '@/features/render-engine/pictures/browser-mask-inputs'
import { parseHex } from '@/features/colour/colour-value'
import type { Rgba } from '@/features/colour/colour-value'
import type { MaskTint } from '@/features/masks/mask-tint'
import {
  changedParts,
  markOf,
} from '@/features/render-engine/pictures/painting-changes'
import type { PaintingMark } from '@/features/render-engine/pictures/painting-changes'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

const CHANNELS = 4

/** How the canvas shows a mask while it is edited: tinted over the picture, or alone as its greys. Screen only; never saved. */
export type MaskViewMode = 'tint' | 'alone'

/** A mask's greys over the space it lies in, at `scale` over `box` of that space: 0 hides, 255 shows. */
export interface MaskViewPicture {
  box: Box
  scale: number
  width: number
  height: number
  greys: Uint8Array<ArrayBuffer>
}

/** A mask's greys as the server draws them for a mask only it can read: where they lie in the mask's space, and the greys as a one-channel PNG in base64. */
export interface DrawnMaskView {
  box: Box
  scale: number
  width: number
  height: number
  png: string
}

/** What the canvas shows a mask of while it is edited: a step's own mask or a mask layer's, or a pixel layer's selection in Quick Mask. */
export const MASK_VIEW_OF = ['mask', 'selection'] as const
export type MaskViewOf = (typeof MASK_VIEW_OF)[number]

/** The selection that covers what a mask shows, in the mask's own space (the canvas's size): the mask loaded whole, as Load mask as selection loads one. `painting` carries the strokes of its painting, which only the server reads. */
export function maskViewSelection(
  mask: Mask,
  canvas: Size,
  painting?: ReadonlyArray<Stroke>,
): Selection {
  return selectionOf({
    kind: 'mask',
    mask: {
      mask,
      canvas: { width: canvas.width, height: canvas.height },
      ...(painting === undefined ? {} : { painting: [...painting] }),
    },
  })
}

/**
 * A mask's greys over the part of its space on the canvas (masks section 6),
 * worked out with the coverage the picture is masked with, so the tint is
 * exactly where the mask hides; at no more than `longestSide` pixels across.
 * A Quick Mask with nothing selected (`undefined`) hides everything.
 */
export function maskViewPicture(
  selection: Selection | undefined,
  clip: ReadonlyArray<readonly [number, number]>,
  longestSide: number,
  inputsOf: LoadedMaskInputs = NO_LOADED_INPUTS,
): MaskViewPicture {
  const scale = selectionOutlineScale(clip, longestSide)
  const box = clipBox(clip, scale)
  const width = box.right - box.left
  const height = box.bottom - box.top
  const greys =
    selection === undefined
      ? new Uint8Array(width * height)
      : selectionCoverage(
          selection,
          clip,
          { x: scale, y: scale },
          box,
          inputsOf,
        )
  return { box, scale, width, height, greys }
}

/**
 * A mask the browser plan draws, its greys over the part of its space on
 * the canvas (masks decisions 9 and 23): its library images as `read`
 * decoded them and its painting, a stroke being painted included, worked out
 * with the coverage the picture is masked with; at no more than
 * `longestSide` pixels across.
 */
export function plannedMaskViewPicture(
  planned: PlannedMask,
  space: Size,
  clip: ReadonlyArray<readonly [number, number]>,
  longestSide: number,
  read: MaskImageRead,
  before?: PlannedMaskView,
): PlannedMaskView {
  const scale = selectionOutlineScale(clip, longestSide)
  const box = clipBox(clip, scale)
  const drawnAt = { x: scale, y: scale }
  const inputs = browserMaskInputs(
    planned.mask,
    planned.images,
    planned.painting,
    drawnAt,
    read,
  )
  const mark =
    inputs.painting === undefined ? undefined : markOf(inputs.painting)
  const picture = {
    box,
    scale,
    width: box.right - box.left,
    height: box.bottom - box.top,
    maskName: JSON.stringify([planned.mask, planned.images, space]),
    ...(mark === undefined ? {} : { mark }),
  }
  viewSerial += 1
  const serial = viewSerial
  const parts = changedSince(before, picture)
  if (parts === undefined || before === undefined)
    return {
      ...picture,
      serial,
      greys: maskCoverage(planned.mask, space, inputs, drawnAt, box),
    }
  const redrawnParts: Box[] = []
  const greys = before.greys.slice()
  const reach = maskReach(planned.mask, drawnAt)
  for (const part of parts) {
    const redrawn = {
      left: Math.max(box.left, part.left - reach.x),
      top: Math.max(box.top, part.top - reach.y),
      right: Math.min(box.right, part.right + reach.x),
      bottom: Math.min(box.bottom, part.bottom + reach.y),
    }
    if (redrawn.right <= redrawn.left || redrawn.bottom <= redrawn.top) continue
    redrawnParts.push(redrawn)
    const patch = maskCoverage(planned.mask, space, inputs, drawnAt, redrawn)
    const across = redrawn.right - redrawn.left
    for (let row = redrawn.top; row < redrawn.bottom; row += 1)
      greys.set(
        patch.subarray(
          (row - redrawn.top) * across,
          (row - redrawn.top + 1) * across,
        ),
        (row - box.top) * picture.width + (redrawn.left - box.left),
      )
  }
  recordViewChange(serial, before.serial, redrawnParts)
  return { ...picture, serial, greys }
}

/** A mask view the browser plan draws, with what it was worked out from, so the next can work out again only what a stroke being painted changed. */
export interface PlannedMaskView extends MaskViewPicture {
  maskName: string
  mark?: PaintingMark
  /** Names this view; a view worked out from it says so in `from`. */
  serial: number
}

/** How many views back the parts each one changed are remembered. */
const VIEW_CHANGES_KEPT = 64

/** Each view worked out from another: the one it came from and the parts that changed, in the view's pixels. */
const VIEW_CHANGES = new Map<number, { from: number; parts: Box[] }>()

let viewSerial = 0

function recordViewChange(serial: number, from: number, parts: Box[]): void {
  VIEW_CHANGES.set(serial, { from, parts })
  for (const oldest of VIEW_CHANGES.keys()) {
    if (VIEW_CHANGES.size <= VIEW_CHANGES_KEPT) break
    VIEW_CHANGES.delete(oldest)
  }
}

/** The parts of `view` that changed since the view numbered `since`, in the view's pixels; undefined when it was not worked out from that view or that is no longer remembered. */
export function viewPartsSince(
  view: PlannedMaskView,
  since: number,
): Box[] | undefined {
  const parts: Box[] = []
  let serial = view.serial
  while (serial !== since) {
    const change = VIEW_CHANGES.get(serial)
    if (change === undefined) return undefined
    parts.push(...change.parts)
    serial = change.from
  }
  return parts
}

/** Where the painting changed since `before`, for a view of the same mask over the same box; undefined when it must be worked out whole. */
function changedSince(
  before: PlannedMaskView | undefined,
  now: Omit<PlannedMaskView, 'greys' | 'serial'>,
): Box[] | undefined {
  if (
    before === undefined ||
    before.maskName !== now.maskName ||
    before.scale !== now.scale ||
    before.box.left !== now.box.left ||
    before.box.top !== now.box.top ||
    before.box.right !== now.box.right ||
    before.box.bottom !== now.box.bottom ||
    before.mark === undefined ||
    now.mark === undefined
  )
    return undefined
  return changedParts(before.mark, now.mark)
}

/** A tint's channels as bytes, with its alpha where the mask is black. */
function tintBytes({ colour, opacity }: MaskTint): Rgba {
  const solid = parseHex(colour)
  if (solid === undefined) throw new RangeError(`"${colour}" is not a colour.`)
  return { ...solid, alpha: Math.round((opacity / PERCENT) * BYTE_MAX) }
}

/** Writes the tint over what `grey` hides into the pixel at `at`: less where grey, clear where shown. */
function tintPixel(
  pixels: Uint8ClampedArray,
  at: number,
  grey: number,
  { r, g, b, alpha }: Rgba,
): void {
  pixels[at] = r
  pixels[at + 1] = g
  pixels[at + 2] = b
  pixels[at + 3] = Math.round((alpha * (BYTE_MAX - grey)) / BYTE_MAX)
}

/** Writes the view of the greys in `part` of a picture `width` across into `pixels`: the tint over what it hides, or with no tint the mask alone as its greys. */
export function viewPixelsInto(
  pixels: Uint8ClampedArray,
  greys: Uint8Array,
  width: number,
  part: { left: number; top: number; right: number; bottom: number },
  tint: MaskTint | undefined,
): void {
  const bytes = tint && tintBytes(tint)
  for (let row = part.top; row < part.bottom; row += 1) {
    for (let column = part.left; column < part.right; column += 1) {
      const index = row * width + column
      const grey = greys[index] ?? 0
      const at = index * CHANNELS
      if (bytes !== undefined) {
        tintPixel(pixels, at, grey, bytes)
        continue
      }
      pixels[at] = grey
      pixels[at + 1] = grey
      pixels[at + 2] = grey
      pixels[at + 3] = BYTE_MAX
    }
  }
}

/** The tint over what the greys hide. */
export function maskTintPixels(
  greys: Uint8Array,
  tint: MaskTint,
): Uint8ClampedArray<ArrayBuffer> {
  const bytes = tintBytes(tint)
  const pixels = new Uint8ClampedArray(greys.length * CHANNELS)
  for (const [index, grey] of greys.entries())
    tintPixel(pixels, index * CHANNELS, grey, bytes)
  return pixels
}

/** The mask alone: its greys, opaque. */
export function maskAlonePixels(
  greys: Uint8Array,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(greys.length * CHANNELS)
  for (const [index, grey] of greys.entries()) {
    const at = index * CHANNELS
    pixels[at] = grey
    pixels[at + 1] = grey
    pixels[at + 2] = grey
    pixels[at + 3] = BYTE_MAX
  }
  return pixels
}
