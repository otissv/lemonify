import { describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { BrowserStep } from '@/features/pipeline/plan/browser-plan'
import type {
  BrowserVersion,
  DrawContext,
} from '@/features/render-engine/browser-version'
import {
  convolvedPicture,
  fixedBlurredPicture,
  separablyConvolvedPicture,
} from '@/features/render-engine/pictures/convolved-picture'
import {
  fixedPointMask,
  gaussianMask,
} from '@/features/render-engine/pictures/filter-kernels'
import {
  levelSize,
  wholeArea,
} from '@/features/render-engine/pictures/level-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { resizedPicture } from '@/features/render-engine/pictures/resized-picture'
import { sharpenedPicture } from '@/features/render-engine/pictures/sharpened-picture'
import { recordingPicture } from '@/features/render-engine/testing/recording-picture'
import {
  MILD_BLUR,
  MILD_SHARPEN,
  SHARP_FILTER_VERSIONS,
  sharpConvolveKernel,
} from '@/features/render-engine/versions/sharp/filter-versions'

const FULL = { width: 200, height: 150 }

function pictureAt(level: number): LevelPicture {
  return recordingPicture(`picture@${level}`, levelSize(FULL, level), FULL)
}

function contextAt(level: number): DrawContext & { asked: number[] } {
  const asked: number[] = []
  return {
    asked,
    level,
    image() {
      throw new Error('A filter step reads no image.')
    },
    picture() {
      throw new Error('A filter step draws no picture of its own.')
    },
    lut: () => {
      throw new Error('No LUT is read.')
    },
    maskImage(): never {
      throw new Error('This step reads no mask image.')
    },
    before(at) {
      asked.push(at)
      return pictureAt(at)
    },
  }
}

function versionOf(op: string): BrowserVersion {
  const version =
    SHARP_FILTER_VERSIONS[op as keyof typeof SHARP_FILTER_VERSIONS]
  if (version === undefined) throw new Error(`No browser version of ${op}.`)
  return version
}

function draw(
  op: string,
  options: SharpStep['options'],
  context: DrawContext,
): LevelPicture {
  const step = createSharpStep(op, options)
  const version = versionOf(op)
  const browserStep: BrowserStep = { stepId: step.id, step, version }
  return version.draw(browserStep, pictureAt(context.level), context)
}

function accepts(
  op: string,
  options: SharpStep['options'],
): boolean | undefined {
  return versionOf(op).accepts?.(createSharpStep(op, options))
}

function nodesOf(picture: LevelPicture): unknown {
  return {
    size: picture.size,
    drawn: picture.drawn,
    region: picture.region(wholeArea(picture.drawn)),
  }
}

/** What a step drawn at `at` for a view at `level` gives: drawn there, then shrunk to the view. */
function shrunk(picture: LevelPicture, level: number): LevelPicture {
  return resizedPicture(picture, levelSize(FULL, level))
}

describe('the filter steps the browser draws (section 6 of the browser preview to-do)', () => {
  it('draws blur, sharpen and convolve', () => {
    expect(Object.keys(SHARP_FILTER_VERSIONS).sort()).toEqual([
      'blur',
      'convolve',
      'sharpen',
    ])
  })
})

describe('Sharp’s blur in the browser', () => {
  it('draws the mild blur as Sharp’s three by three average, as near full size as fits (decision 33)', () => {
    expect(nodesOf(draw('blur', {}, contextAt(0)))).toEqual(
      nodesOf(convolvedPicture(pictureAt(0), MILD_BLUR)),
    )
    const context = contextAt(4)
    expect(nodesOf(draw('blur', {}, context))).toEqual(
      nodesOf(shrunk(convolvedPicture(pictureAt(1), MILD_BLUR), 4)),
    )
    expect(context.asked).toEqual([1])
  })

  it('draws a Gaussian blur with libvips’ fixed-point mask at full size', () => {
    const mask = fixedPointMask(gaussianMask(2.5, 0.2, true))
    expect(nodesOf(draw('blur', { sigma: 2.5 }, contextAt(0)))).toEqual(
      nodesOf(fixedBlurredPicture(pictureAt(0), mask)),
    )
  })

  it('takes the least amplitude it is given', () => {
    const mask = fixedPointMask(gaussianMask(1.2, 0.05, true))
    expect(
      nodesOf(draw('blur', { sigma: 1.2, minAmplitude: 0.05 }, contextAt(0))),
    ).toEqual(nodesOf(fixedBlurredPicture(pictureAt(0), mask)))
  })

  it('draws one at float precision across and down in one pass', () => {
    const mask = gaussianMask(1.5, 0.2, false)
    expect(
      nodesOf(draw('blur', { sigma: 1.5, precision: 'float' }, contextAt(0))),
    ).toEqual(nodesOf(separablyConvolvedPicture(pictureAt(0), mask)))
  })

  it('draws a wide blur at the coarsest level where its sigma still spans two pixels, its sigma shrunk with the picture', () => {
    const context = contextAt(5)
    const mask = fixedPointMask(gaussianMask(40 / 16, 0.2, true))
    expect(nodesOf(draw('blur', { sigma: 40 }, context))).toEqual(
      nodesOf(shrunk(fixedBlurredPicture(pictureAt(4), mask), 5)),
    )
    expect(context.asked).toEqual([4])
  })

  it('draws a narrow blur as near full size as fits', () => {
    const context = contextAt(5)
    const mask = fixedPointMask(gaussianMask(1 / 4, 0.2, true))
    expect(nodesOf(draw('blur', { sigma: 1 }, context))).toEqual(
      nodesOf(shrunk(fixedBlurredPicture(pictureAt(2), mask), 5)),
    )
  })

  it('draws a wide blur at the view itself when that is coarse enough', () => {
    const mask = fixedPointMask(gaussianMask(40 / 4, 0.2, true))
    expect(nodesOf(draw('blur', { sigma: 40 }, contextAt(2)))).toEqual(
      nodesOf(fixedBlurredPicture(pictureAt(2), mask)),
    )
  })

  it('turns down what it cannot match: the approximate precision, and a mask that lets an opaque picture through, as some sigmas’ do (decision 31)', () => {
    expect(accepts('blur', { sigma: 1.7, precision: 'float' })).toBe(false)
    expect(accepts('blur', { sigma: 2, precision: 'approximate' })).toBe(false)
    expect(accepts('blur', { sigma: 0.45, minAmplitude: 0.05 })).toBe(false)
    expect(accepts('blur', { sigma: 2 })).toBe(true)
    expect(accepts('blur', {})).toBe(true)
  })

  it('turns down a blur too wide to draw in time, which the server draws', () => {
    expect(accepts('blur', { sigma: 60 })).toBe(true)
    expect(accepts('blur', { sigma: 100 })).toBe(false)
    expect(accepts('blur', { sigma: 8.1, precision: 'float' })).toBe(true)
    expect(accepts('blur', { sigma: 12, precision: 'float' })).toBe(false)
  })
})

describe('Sharp’s sharpen in the browser', () => {
  it('turns down an m1 or m2 above 2, which the server draws (decision 34)', () => {
    expect(accepts('sharpen', { sigma: 1.5, m1: 2, m2: 2 })).toBe(true)
    expect(accepts('sharpen', { sigma: 1.5 })).toBe(true)
    expect(accepts('sharpen', {})).toBe(true)
    expect(accepts('sharpen', { sigma: 1.5, m1: 2.5 })).toBe(false)
    expect(accepts('sharpen', { sigma: 1.5, m2: 3 })).toBe(false)
    expect(accepts('sharpen', { sigma: 3, m1: 100, m2: 100 })).toBe(false)
  })

  it('draws the mild sharpen as Sharp’s three by three kernel, as near full size as fits', () => {
    expect(nodesOf(draw('sharpen', {}, contextAt(0)))).toEqual(
      nodesOf(convolvedPicture(pictureAt(0), MILD_SHARPEN)),
    )
    expect(nodesOf(draw('sharpen', {}, contextAt(5)))).toEqual(
      nodesOf(shrunk(convolvedPicture(pictureAt(2), MILD_SHARPEN), 5)),
    )
  })

  it('draws a sharpen with a sigma in Lab as libvips does, with Sharp’s defaults for what is not given, as near full size as fits', () => {
    const sharpening = {
      mask: gaussianMask(1.5, 0.1, true),
      flat: 1,
      jagged: 2,
      threshold: 2,
      brightest: 10,
      darkest: 20,
    }
    expect(nodesOf(draw('sharpen', { sigma: 1.5 }, contextAt(0)))).toEqual(
      nodesOf(sharpenedPicture(pictureAt(0), sharpening)),
    )
    expect(accepts('sharpen', { sigma: 1.5 })).toBe(true)
  })

  it('takes every option it is given, and shrinks the sigma with the picture', () => {
    const options = { sigma: 3, m1: 0.5, m2: 1.5, x1: 1, y2: 20, y3: 5 }
    const sharpening = {
      mask: gaussianMask(3 / 4, 0.1, true),
      flat: 0.5,
      jagged: 1.5,
      threshold: 1,
      brightest: 20,
      darkest: 5,
    }
    expect(nodesOf(draw('sharpen', options, contextAt(5)))).toEqual(
      nodesOf(shrunk(sharpenedPicture(pictureAt(2), sharpening), 5)),
    )
  })
})

describe('Sharp’s convolve in the browser', () => {
  const EMBOSS = [-2, -1, 0, -1, 1, 1, 0, 1, 2]

  it('draws the kernel as Sharp hands it to libvips, as near full size as fits', () => {
    const options = { width: 3, height: 3, kernel: EMBOSS }
    const kernel = sharpConvolveKernel({ op: 'convolve', ...options })
    expect(nodesOf(draw('convolve', options, contextAt(0)))).toEqual(
      nodesOf(convolvedPicture(pictureAt(0), kernel)),
    )
    expect(nodesOf(draw('convolve', options, contextAt(4)))).toEqual(
      nodesOf(shrunk(convolvedPicture(pictureAt(1), kernel), 4)),
    )
  })

  it('turns down a kernel that would make an opaque picture see-through, since Sharp convolves an opaque one without its alpha (decision 31)', () => {
    expect(accepts('convolve', { width: 3, height: 3, kernel: EMBOSS })).toBe(
      true,
    )
    expect(
      accepts('convolve', {
        width: 3,
        height: 3,
        kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1],
      }),
    ).toBe(false)
    expect(
      accepts('convolve', {
        width: 3,
        height: 3,
        kernel: [1, 2, 1, 2, 4, 2, 1, 2, 1],
        scale: 20,
        offset: 3,
      }),
    ).toBe(false)
  })

  it('turns down a kernel Sharp refuses, narrower or shorter than three', () => {
    expect(
      accepts('convolve', { width: 3, height: 1, kernel: [1, 2, 1] }),
    ).toBe(false)
  })

  it('turns down a kernel too large to draw in time, which the server draws', () => {
    const side = 33
    const kernel = Array.from({ length: side * side }, () => 1)
    expect(accepts('convolve', { width: side, height: side, kernel })).toBe(
      false,
    )
  })
})

describe('a convolve step’s kernel as Sharp hands it to libvips', () => {
  const kernel = [1, 2, 1, 2, 4, 2, 1, 2, 1]

  it('takes the scale and offset given as whole numbers', () => {
    expect(
      sharpConvolveKernel({
        op: 'convolve',
        width: 3,
        height: 3,
        kernel,
        scale: 20,
        offset: 3,
      }),
    ).toEqual({
      width: 3,
      height: 3,
      weights: kernel,
      scale: 20,
      offset: 3,
    })
  })

  it('scales by the sum of the weights, and adds nothing, for a missing or fractional scale or offset', () => {
    expect(
      sharpConvolveKernel({
        op: 'convolve',
        width: 3,
        height: 3,
        kernel,
        scale: 2.5,
        offset: 0.5,
      }),
    ).toMatchObject({
      scale: 16,
      offset: 0,
    })
  })

  it('scales by at least one', () => {
    expect(
      sharpConvolveKernel({
        op: 'convolve',
        width: 3,
        height: 3,
        kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1],
      }).scale,
    ).toBe(1)
    expect(
      sharpConvolveKernel({
        op: 'convolve',
        width: 3,
        height: 3,
        kernel,
        scale: 0,
      }).scale,
    ).toBe(1)
  })
})
