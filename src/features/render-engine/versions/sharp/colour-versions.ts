import type { BrowserVersion } from '@/features/render-engine/browser-version'
import { colourPicture } from '@/features/render-engine/pictures/colour-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  gammaDraw,
  greyscaleDraw,
  linearDraw,
  modulateDraw,
  negateDraw,
  opacityDraw,
  recombDraw,
  thresholdDraw,
  tintDraw,
  UNCHANGED,
} from '@/features/render-engine/versions/sharp/colour-numbers'
import type { ColourDraw } from '@/features/render-engine/versions/sharp/colour-numbers'
import {
  AT_THE_VIEW,
  NEAR_FULL_SIZE,
  sharpVersion,
} from '@/features/render-engine/versions/sharp/sharp-step-version'
import type {
  DrawLevel,
  SharpOpOf,
} from '@/features/render-engine/versions/sharp/sharp-step-version'
import type { SharpOp } from '@/lib/images/sharp/ops'

type ColourOpName =
  | 'negate'
  | 'linear'
  | 'recomb'
  | 'threshold'
  | 'greyscale'
  | 'grayscale'
  | 'gamma'
  | 'tint'
  | 'modulate'
  | 'opacity'

function colourVersion<Name extends ColourOpName>(
  name: Name,
  drawOf: (op: SharpOpOf<Name>) => ColourDraw,
  drawsAt: DrawLevel = AT_THE_VIEW,
): BrowserVersion {
  return sharpVersion(name, {
    drawsAt: () => drawsAt,
    accepts: (op) => drawOf(op) !== undefined,
    leaves: (op) => drawOf(op) === UNCHANGED,
    draw(op, input) {
      const numbers = drawOf(op)
      if (numbers === undefined || numbers === UNCHANGED) {
        throw new RenderPlanError(
          `The browser does not draw ${name} with these options.`,
        )
      }
      return colourPicture(input, numbers)
    },
  })
}

/** The Sharp colour steps the browser draws pixel by pixel, each as libvips does on 8-bit sRGB (section 6 of the browser preview to-do). */
export const SHARP_COLOUR_VERSIONS: Readonly<
  Partial<Record<SharpOp['op'], BrowserVersion>>
> = {
  negate: colourVersion('negate', negateDraw),
  linear: colourVersion('linear', linearDraw),
  recomb: colourVersion('recomb', recombDraw),
  threshold: colourVersion('threshold', thresholdDraw, NEAR_FULL_SIZE),
  greyscale: colourVersion('greyscale', greyscaleDraw),
  grayscale: colourVersion('grayscale', greyscaleDraw),
  gamma: colourVersion('gamma', gammaDraw),
  tint: colourVersion('tint', tintDraw),
  modulate: colourVersion('modulate', modulateDraw),
  opacity: colourVersion('opacity', opacityDraw),
}
