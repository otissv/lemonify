import type { BrowserVersion } from '@/features/render-engine/browser-version'
import {
  convolvedPicture,
  fixedBlurredPicture,
  separablyConvolvedPicture,
} from '@/features/render-engine/pictures/convolved-picture'
import {
  fixedKeepsOpaque,
  fixedPointMask,
  gaussianMask,
  kernelKeepsOpaque,
  separableKeepsOpaque,
} from '@/features/render-engine/pictures/filter-kernels'
import type { Kernel } from '@/features/render-engine/pictures/filter-kernels'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { sharpenedPicture } from '@/features/render-engine/pictures/sharpened-picture'
import type { Sharpening } from '@/features/render-engine/pictures/sharpened-picture'
import {
  finestLevel,
  NEAR_FULL_SIZE,
  sharpVersion,
} from '@/features/render-engine/versions/sharp/sharp-step-version'
import type {
  DrawLevel,
  SharpOpOf,
} from '@/features/render-engine/versions/sharp/sharp-step-version'

/** Sharp's mild blur: the average of each pixel and its eight neighbours. */
export const MILD_BLUR: Kernel = {
  width: 3,
  height: 3,
  weights: [1, 1, 1, 1, 1, 1, 1, 1, 1],
  scale: 9,
  offset: 0,
}

/** Sharp's mild sharpen. */
export const MILD_SHARPEN: Kernel = {
  width: 3,
  height: 3,
  weights: [-1, -1, -1, -1, 32, -1, -1, -1, -1],
  scale: 24,
  offset: 0,
}

/** Sharp's least amplitude of a Gaussian blur's mask when none is given. */
const DEFAULT_MIN_AMPLITUDE = 0.2
/** The narrowest and widest kernel side Sharp's convolve takes. */
const KERNEL_SIDE = { least: 3, most: 1001 }
/** The most weights a pixel of a two-dimensional kernel reads that the browser draws, so a region draws in a frame or two; the server draws larger ones. */
const MOST_KERNEL_TAPS = 1024
/** The most weights a pass of a fixed-point blur reads that the browser draws; the server draws wider ones. */
const MOST_MASK_TAPS = 255
/** A blur is drawn at the coarsest level its sigma still spans this many pixels at: past that, the picture's pixels shape it more than the blur. */
const BLUR_DETAIL = 2

/** Sharp's `convolve` kernel: a scale or offset that is not a whole number is the weights' sum, or 0, and the scale is at least 1. */
export function sharpConvolveKernel(op: SharpOpOf<'convolve'>): Kernel {
  let sum = 0
  for (const weight of op.kernel) sum += weight
  const scale =
    op.scale !== undefined && Number.isInteger(op.scale) ? op.scale : sum
  const offset =
    op.offset !== undefined && Number.isInteger(op.offset) ? op.offset : 0
  return {
    width: op.width,
    height: op.height,
    weights: op.kernel,
    scale: Math.max(scale, 1),
    offset,
  }
}

/** The coarsest level, no coarser than the view, at which `sigma` still spans `BLUR_DETAIL` pixels; no finer than `finestLevel`. */
function blurLevel(sigma: number): DrawLevel {
  const coarsest = Math.floor(Math.log2(sigma / BLUR_DETAIL))
  return (level) => Math.max(finestLevel(level), Math.min(level, coarsest))
}

/** A Gaussian blur's sigma at `level`, shrunk with the picture. */
function sigmaAt(sigma: number, level: number): number {
  return sigma / 2 ** level
}

type GaussianBlur = SharpOpOf<'blur'> & { sigma: number }

function isGaussian(op: SharpOpOf<'blur'>): op is GaussianBlur {
  return op.sigma !== undefined
}

/** Whether the browser draws a Gaussian blur as the server does: libvips' integer or float mask, small enough, and keeping an opaque picture opaque (decision 31). */
function acceptsGaussian(op: GaussianBlur): boolean {
  const minAmplitude = op.minAmplitude ?? DEFAULT_MIN_AMPLITUDE
  switch (op.precision ?? 'integer') {
    case 'integer': {
      const mask = gaussianMask(op.sigma, minAmplitude, true)
      return (
        mask.weights.length <= MOST_MASK_TAPS &&
        fixedKeepsOpaque(fixedPointMask(mask))
      )
    }
    case 'float': {
      const mask = gaussianMask(op.sigma, minAmplitude, false)
      return (
        mask.weights.length ** 2 <= MOST_KERNEL_TAPS &&
        separableKeepsOpaque(mask)
      )
    }
    case 'approximate':
      return false
  }
}

/** A Gaussian blur drawn at `level` with its sigma shrunk to it. */
function gaussianBlurred(
  op: GaussianBlur,
  input: LevelPicture,
  level: number,
): LevelPicture {
  const sigma = sigmaAt(op.sigma, level)
  const minAmplitude = op.minAmplitude ?? DEFAULT_MIN_AMPLITUDE
  if (op.precision === 'float')
    return separablyConvolvedPicture(
      input,
      gaussianMask(sigma, minAmplitude, false),
    )
  return fixedBlurredPicture(
    input,
    fixedPointMask(gaussianMask(sigma, minAmplitude, true)),
  )
}

const BLUR_VERSION = sharpVersion('blur', {
  drawsAt: (op) => (isGaussian(op) ? blurLevel(op.sigma) : NEAR_FULL_SIZE),
  accepts: (op) => !isGaussian(op) || acceptsGaussian(op),
  leaves: () => false,
  draw: (op, input, context) =>
    isGaussian(op)
      ? gaussianBlurred(op, input, context.level)
      : convolvedPicture(input, MILD_BLUR),
})

/** libvips' sharpen's least amplitude of its Gaussian mask. */
const SHARPEN_MIN_AMPLITUDE = 0.1
/** Sharp's sharpen options when a sigma is given without them. */
const SHARPEN_DEFAULTS = { m1: 1, m2: 2, x1: 2, y2: 10, y3: 20 }

/** How a sharpen with a sigma sharpens at `level`, its sigma shrunk with the picture. */
function sharpeningAt(
  op: SharpOpOf<'sharpen'>,
  sigma: number,
  level: number,
): Sharpening {
  return {
    mask: gaussianMask(sigmaAt(sigma, level), SHARPEN_MIN_AMPLITUDE, true),
    flat: op.m1 ?? SHARPEN_DEFAULTS.m1,
    jagged: op.m2 ?? SHARPEN_DEFAULTS.m2,
    threshold: op.x1 ?? SHARPEN_DEFAULTS.x1,
    brightest: op.y2 ?? SHARPEN_DEFAULTS.y2,
    darkest: op.y3 ?? SHARPEN_DEFAULTS.y3,
  }
}

/** The strongest m1 and m2 the browser sharpens with as the server does; the server draws a stronger sharpen (decision 34 of the browser preview to-do). */
const MOST_SHARPENING = 2

/** The mild sharpen is a kernel; one with a sigma is libvips' sharpen in Lab. Both are drawn as near full size as fits (decision 33). */
const SHARPEN_VERSION = sharpVersion('sharpen', {
  drawsAt: () => NEAR_FULL_SIZE,
  accepts: (op) =>
    (op.m1 ?? SHARPEN_DEFAULTS.m1) <= MOST_SHARPENING &&
    (op.m2 ?? SHARPEN_DEFAULTS.m2) <= MOST_SHARPENING,
  leaves: () => false,
  draw: (op, input, context) =>
    op.sigma === undefined
      ? convolvedPicture(input, MILD_SHARPEN)
      : sharpenedPicture(input, sharpeningAt(op, op.sigma, context.level)),
})

/** Whether the browser draws a kernel as the server does: one Sharp takes, small enough, keeping an opaque picture opaque (decision 31). */
function acceptsKernel(op: SharpOpOf<'convolve'>): boolean {
  const sides = [op.width, op.height]
  const taken = sides.every(
    (side) => side >= KERNEL_SIDE.least && side <= KERNEL_SIDE.most,
  )
  return (
    taken &&
    op.width * op.height <= MOST_KERNEL_TAPS &&
    kernelKeepsOpaque(sharpConvolveKernel(op))
  )
}

const CONVOLVE_VERSION = sharpVersion('convolve', {
  drawsAt: () => NEAR_FULL_SIZE,
  accepts: acceptsKernel,
  leaves: () => false,
  draw: (op, input) => convolvedPicture(input, sharpConvolveKernel(op)),
})

/**
 * The filter steps the browser draws (section 6 of the browser preview
 * to-do), each as libvips does in Sharp's pipeline: premultiplied, filtered,
 * and made straight again. A kernel in pixels is drawn as near full size as
 * fits (decision 33); a Gaussian blur at the coarsest level its sigma still
 * shapes.
 */
export const SHARP_FILTER_VERSIONS = {
  blur: BLUR_VERSION,
  sharpen: SHARPEN_VERSION,
  convolve: CONVOLVE_VERSION,
} as const satisfies Readonly<Record<string, BrowserVersion>>
