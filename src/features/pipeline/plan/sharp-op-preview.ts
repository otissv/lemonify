import type { SharpStep } from '@/features/pipeline/pipeline'
import {
  BLUR_SIGMA_MIN,
  SHARPEN_SIGMA_MIN,
} from '@/lib/images/sharp/ops-filter'
import type { SharpOp } from '@/lib/images/sharp/ops'

/** How an option measured in pixels is multiplied by the preview scale. */
const PixelRule = {
  /** A count of pixels that may be 0, such as a margin or an offset. */
  Whole: 'whole',
  /** A count of pixels of at least 1, such as a width. */
  Positive: 'positive',
  /** A distance that need not be whole, such as an affine offset. */
  Length: 'length',
} as const

type PixelRule =
  | (typeof PixelRule)[keyof typeof PixelRule]
  /** A radius that Sharp takes no smaller than `min`. */
  | { min: number }

type NumericOption<Op> = {
  [Key in keyof Op]-?: NonNullable<Op[Key]> extends number ? Key : never
}[keyof Op]

/** What decision 14 of the browser preview to-do says about one Sharp operation. */
type SharpOpPreview<Op> =
  /** Its options measured in pixels, multiplied by the scale; any other option is the same at any size. */
  | { pixels: Partial<Record<NumericOption<Op>, PixelRule>> }
  /** It reads something the scale cannot reach, such as a fixed kernel or a second image at its own size, so the server draws it (decision 5). */
  | { cannotScale: string }

const SAME_AT_ANY_SIZE = { pixels: {} } as const
const SECOND_IMAGE = { cannotScale: 'It reads a second image at its own size.' }

/** Every Sharp operation at the preview scale; adding an operation adds an entry here. */
export const SHARP_OP_PREVIEW: {
  [Op in SharpOp['op']]: SharpOpPreview<Extract<SharpOp, { op: Op }>>
} = {
  resize: { pixels: { width: 'positive', height: 'positive' } },
  scale: SAME_AT_ANY_SIZE,
  extend: {
    pixels: { top: 'whole', left: 'whole', bottom: 'whole', right: 'whole' },
  },
  extract: {
    pixels: {
      left: 'whole',
      top: 'whole',
      width: 'positive',
      height: 'positive',
    },
  },
  trim: { pixels: { margin: 'whole' } },
  rotate: SAME_AT_ANY_SIZE,
  autoOrient: SAME_AT_ANY_SIZE,
  flip: SAME_AT_ANY_SIZE,
  flop: SAME_AT_ANY_SIZE,
  affine: {
    pixels: { idx: 'length', idy: 'length', odx: 'length', ody: 'length' },
  },
  sharpen: { pixels: { sigma: { min: SHARPEN_SIGMA_MIN } } },
  blur: { pixels: { sigma: { min: BLUR_SIGMA_MIN } } },
  convolve: {
    cannotScale: 'Its kernel is a fixed number of pixels across.',
  },
  median: { pixels: { size: 'positive' } },
  dilate: { pixels: { width: 'positive' } },
  erode: { pixels: { width: 'positive' } },
  flatten: SAME_AT_ANY_SIZE,
  unflatten: SAME_AT_ANY_SIZE,
  gamma: SAME_AT_ANY_SIZE,
  negate: SAME_AT_ANY_SIZE,
  normalise: SAME_AT_ANY_SIZE,
  normalize: SAME_AT_ANY_SIZE,
  clahe: { pixels: { width: 'positive', height: 'positive' } },
  threshold: SAME_AT_ANY_SIZE,
  boolean: SECOND_IMAGE,
  linear: SAME_AT_ANY_SIZE,
  recomb: SAME_AT_ANY_SIZE,
  modulate: SAME_AT_ANY_SIZE,
  tint: SAME_AT_ANY_SIZE,
  opacity: SAME_AT_ANY_SIZE,
  greyscale: SAME_AT_ANY_SIZE,
  grayscale: SAME_AT_ANY_SIZE,
  pipelineColourspace: SAME_AT_ANY_SIZE,
  pipelineColorspace: SAME_AT_ANY_SIZE,
  toColourspace: SAME_AT_ANY_SIZE,
  toColorspace: SAME_AT_ANY_SIZE,
  removeAlpha: SAME_AT_ANY_SIZE,
  ensureAlpha: SAME_AT_ANY_SIZE,
  extractChannel: SAME_AT_ANY_SIZE,
  joinChannel: SECOND_IMAGE,
  bandbool: SAME_AT_ANY_SIZE,
  composite: {
    cannotScale: 'It places other images at their own size and position.',
  },
  toFormat: SAME_AT_ANY_SIZE,
  jpeg: SAME_AT_ANY_SIZE,
  png: SAME_AT_ANY_SIZE,
  webp: SAME_AT_ANY_SIZE,
  gif: SAME_AT_ANY_SIZE,
  avif: SAME_AT_ANY_SIZE,
  heif: SAME_AT_ANY_SIZE,
  tiff: SAME_AT_ANY_SIZE,
  jxl: SAME_AT_ANY_SIZE,
  jp2: SAME_AT_ANY_SIZE,
  raw: SAME_AT_ANY_SIZE,
  tile: SAME_AT_ANY_SIZE,
  timeout: SAME_AT_ANY_SIZE,
  keepMetadata: SAME_AT_ANY_SIZE,
  keepExif: SAME_AT_ANY_SIZE,
  withExif: SAME_AT_ANY_SIZE,
  withExifMerge: SAME_AT_ANY_SIZE,
  keepIccProfile: SAME_AT_ANY_SIZE,
  withIccProfile: SAME_AT_ANY_SIZE,
  keepXmp: SAME_AT_ANY_SIZE,
  withXmp: SAME_AT_ANY_SIZE,
  withMetadata: SAME_AT_ANY_SIZE,
  withDensity: SAME_AT_ANY_SIZE,
}

export function isSharpOpName(op: string): op is SharpOp['op'] {
  return Object.hasOwn(SHARP_OP_PREVIEW, op)
}

function scaledValue(value: number, rule: PixelRule, scale: number): number {
  const exact = value * scale
  if (typeof rule === 'object') return Math.max(rule.min, exact)
  switch (rule) {
    case PixelRule.Whole:
      return Math.round(exact)
    case PixelRule.Positive:
      return Math.max(1, Math.round(exact))
    case PixelRule.Length:
      return exact
  }
}

/** The pixel rule of one option of an operation, read through the entry's own keys. */
function ruleOf(
  pixels: Readonly<Record<string, PixelRule | undefined>>,
  option: string,
): PixelRule | undefined {
  return Object.hasOwn(pixels, option) ? pixels[option] : undefined
}

/**
 * The step as the browser draws it at `scale` times its full size: its
 * options in pixels multiplied by the scale (decision 14 of the browser
 * preview to-do). Undefined when it cannot be scaled faithfully, which keeps
 * it on the server; at full size every step is as it is.
 */
export function sharpStepAtScale(
  step: SharpStep,
  scale: number,
): SharpStep | undefined {
  if (scale === 1) return step
  if (!isSharpOpName(step.op)) return undefined
  const entry: SharpOpPreview<unknown> = SHARP_OP_PREVIEW[step.op]
  if ('cannotScale' in entry) return undefined
  const pixels: Readonly<Record<string, PixelRule | undefined>> = entry.pixels
  const options: SharpStep['options'] = {}
  for (const [option, value] of Object.entries(step.options)) {
    const rule = ruleOf(pixels, option)
    options[option] =
      rule !== undefined && typeof value === 'number'
        ? scaledValue(value, rule, scale)
        : value
  }
  return { ...step, options }
}
