import type { BrowserVersion } from '@/features/render-engine/browser-version'
import { colourPicture } from '@/features/render-engine/pictures/colour-picture'
import { ColourOperation } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  sharpColour,
  tintOf,
} from '@/features/render-engine/versions/sharp/sharp-colour'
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
import { PERCENT } from '@/lib/numbers'

/** A colour step that leaves the picture as it is, as Sharp skips it. */
const UNCHANGED = 'unchanged'

/**
 * How a colour step is drawn: the `ColourOperation` and its numbers,
 * `UNCHANGED`, or undefined when the browser cannot match the server for
 * these options (decision 31 of the browser preview to-do).
 */
type ColourDraw = ReadonlyArray<number> | typeof UNCHANGED | undefined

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

const SHARP_DEFAULT_GAMMA = 2.2
const SHARP_DEFAULT_THRESHOLD = 128
const DEGREES_IN_A_TURN = 360
const COLOUR_BANDS = 3

/** A value for each colour channel: one for all three, or one each; undefined for any other count, such as one for alpha too, which Sharp applies only when the picture has alpha. */
function perChannel(
  values: ReadonlyArray<number>,
): ReadonlyArray<number> | undefined {
  const [first] = values
  if (values.length === 1 && first !== undefined) return [first, first, first]
  return values.length === COLOUR_BANDS ? values : undefined
}

function listOf(
  value: number | ReadonlyArray<number> | undefined,
): ReadonlyArray<number> {
  if (value === undefined) return []
  return typeof value === 'number' ? [value] : value
}

/** Sharp's `linear(a, b)`: a missing a is 1 beside a number b, a missing b is 0 beside a number a, and a and b must be as long as each other. */
function linearDraw(op: SharpOpOf<'linear'>): ColourDraw {
  let a = op.a ?? undefined
  let { b } = op
  if (a === undefined && typeof b === 'number') a = 1
  if (typeof a === 'number' && b === undefined) b = 0
  const as = listOf(a)
  const bs = listOf(b)
  if (as.length !== bs.length) return undefined
  if (as.length === 0) return UNCHANGED
  const times = perChannel(as)
  const plus = perChannel(bs)
  if (times === undefined || plus === undefined) return undefined
  return [ColourOperation.Linear, ...times, ...plus]
}

/** Only a 3 by 3 matrix: a 4 by 4 one fails on a picture with no alpha, which depends on the whole picture. */
function recombDraw(op: SharpOpOf<'recomb'>): ColourDraw {
  const numbers: number[] = [ColourOperation.Recomb]
  for (const row of op.matrix) {
    if (row.length !== COLOUR_BANDS) return undefined
    numbers.push(...row)
  }
  return op.matrix.length === COLOUR_BANDS ? numbers : undefined
}

/** Sharp's `modulate`: a whole number of degrees of hue, taken modulo a turn, and nothing done when every option is its default. */
function modulateDraw(op: SharpOpOf<'modulate'>): ColourDraw {
  const { brightness = 1, saturation = 1, lightness = 0 } = op
  if (op.hue !== undefined && !Number.isInteger(op.hue)) return undefined
  const hue = (op.hue ?? 0) % DEGREES_IN_A_TURN
  const unchanged =
    brightness === 1 && saturation === 1 && hue === 0 && lightness === 0
  if (unchanged) return UNCHANGED
  return [ColourOperation.Modulate, brightness, saturation, hue, lightness]
}

function tintDraw(op: SharpOpOf<'tint'>): ColourDraw {
  const colour = sharpColour(op.colour)
  if (colour === undefined) return undefined
  const tint = tintOf(colour)
  return [ColourOperation.Tint, tint.a, tint.b, tint.strength]
}

/** Drawn at full size: shrunk first, a picture loses which of its pixels pass. */
function thresholdDraw(op: SharpOpOf<'threshold'>): ColourDraw {
  const threshold = op.threshold ?? SHARP_DEFAULT_THRESHOLD
  if (threshold === 0) return UNCHANGED
  return [ColourOperation.Threshold, threshold, op.greyscale === true ? 1 : 0]
}

function gammaDraw(op: SharpOpOf<'gamma'>): ColourDraw {
  const gamma = op.gamma ?? SHARP_DEFAULT_GAMMA
  return [ColourOperation.Gamma, gamma, op.gammaOut ?? gamma]
}

function greyscaleDraw(op: SharpOpOf<'greyscale' | 'grayscale'>): ColourDraw {
  return op.enabled === false ? UNCHANGED : [ColourOperation.Greyscale]
}

/** Negating alpha is turned down: Sharp negates it only when the whole picture has some transparency. */
function negateDraw(op: SharpOpOf<'negate'>): ColourDraw {
  return op.alpha === true ? undefined : [ColourOperation.Negate]
}

function opacityDraw(op: SharpOpOf<'opacity'>): ColourDraw {
  return [ColourOperation.Opacity, op.percent / PERCENT]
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
