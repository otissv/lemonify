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
import { maskCoverage } from '@/features/masks/mask-coverage'
import type { PlannedMask } from '@/features/pipeline/plan/planned-mask'
import { browserMaskInputs } from '@/features/render-engine/pictures/browser-mask-inputs'
import type { MaskImageRead } from '@/features/render-engine/pictures/browser-mask-inputs'
import { BYTE_MAX } from '@/lib/numbers'

const CHANNELS = 4

/** The colour what a mask hides is tinted with while it is edited, as Photoshop's red overlay. */
export const MASK_TINT = { red: 255, green: 0, blue: 0, alpha: 128 } as const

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
): MaskViewPicture {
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
  return {
    box,
    scale,
    width: box.right - box.left,
    height: box.bottom - box.top,
    greys: maskCoverage(planned.mask, space, inputs, drawnAt, box),
  }
}

/** The tint over what the greys hide: red, half see-through where hidden, less where grey, clear where shown. */
export function maskTintPixels(
  greys: Uint8Array,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(greys.length * CHANNELS)
  for (const [index, grey] of greys.entries()) {
    const at = index * CHANNELS
    pixels[at] = MASK_TINT.red
    pixels[at + 1] = MASK_TINT.green
    pixels[at + 2] = MASK_TINT.blue
    pixels[at + 3] = Math.round(
      (MASK_TINT.alpha * (BYTE_MAX - grey)) / BYTE_MAX,
    )
  }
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
