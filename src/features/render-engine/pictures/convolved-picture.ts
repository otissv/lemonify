import { nodeKey } from '@/features/render-engine/passes/node-key'
import { kernelPixels } from '@/features/render-engine/pictures/filter-kernels'
import type {
  FixedPointMask,
  Kernel,
  SeparableMask,
} from '@/features/render-engine/pictures/filter-kernels'
import {
  areaName,
  checkArea,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  DrawnRegion,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import {
  Axis,
  ColourEncoding,
  RenderProgram,
} from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  ImageNode,
  RenderNode,
} from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type { TextureSize } from '@/features/render-engine/renderer'

/** A run of pixels along one side: from `start`, up to but not including `end`. */
interface Span {
  start: number
  end: number
}

/** The pixels a kernel `width` wide reads for `output`: libvips puts its centre half the width in, rounded down; inside the picture, whose edge the shader repeats. */
function kernelSpan(output: Span, width: number, length: number): Span {
  const before = Math.floor(width / 2)
  const after = width - 1 - before
  return {
    start: Math.max(0, output.start - before),
    end: Math.min(length, output.end + after),
  }
}

function spanOf(area: Area, axis: Axis): Span {
  return axis === Axis.Down
    ? { start: area.top, end: area.top + area.height }
    : { start: area.left, end: area.left + area.width }
}

function withSpan(area: Area, axis: Axis, span: Span): Area {
  return axis === Axis.Down
    ? { ...area, top: span.start, height: span.end - span.start }
    : { ...area, left: span.start, width: span.end - span.start }
}

function along(size: TextureSize, axis: Axis): number {
  return axis === Axis.Down ? size.height : size.width
}

/** Weights as an image node a pass reads after its picture. */
function weightsNode(
  weights: ReadonlyArray<number>,
  width: number,
  height: number,
): ImageNode {
  return {
    kind: RenderNodeKind.Image,
    key: nodeKey('kernel', String(width), String(height), weights.join(',')),
    source: {
      kind: PixelSourceKind.Pixels,
      pixels: kernelPixels(weights, width, height),
    },
  }
}

/** A pass over the region of the picture before it, reading its weights after it. */
function passOver(
  before: DrawnRegion,
  weights: ImageNode,
  program: RenderProgram,
  uniforms: ReadonlyArray<number>,
  area: Area,
): DrawnRegion {
  const key = nodeKey(
    before.drawn.key,
    weights.key,
    program,
    uniforms.join(','),
    areaName(area),
  )
  const pass: RenderNode = {
    kind: RenderNodeKind.Pass,
    key,
    program,
    inputs: [before.drawn.key, weights.key],
    uniforms,
    width: area.width,
    height: area.height,
  }
  return {
    nodes: [...before.nodes, weights, pass],
    drawn: { key, width: area.width, height: area.height },
  }
}

/** A `RenderProgram.Convolve` pass over the picture with a kernel `width` by `height`, the weights the image `weights` holds. */
function convolvePicture(
  input: LevelPicture,
  weights: ImageNode,
  shape: {
    width: number
    height: number
    scale: number
    offset: number
    separable: boolean
  },
): LevelPicture {
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      checkArea(input.drawn, area)
      const across = kernelSpan(
        spanOf(area, Axis.Across),
        shape.width,
        input.drawn.width,
      )
      const down = kernelSpan(
        spanOf(area, Axis.Down),
        shape.height,
        input.drawn.height,
      )
      const reads = withSpan(
        withSpan(area, Axis.Across, across),
        Axis.Down,
        down,
      )
      const uniforms = [
        shape.width,
        shape.height,
        shape.scale,
        shape.offset,
        shape.separable ? 1 : 0,
        area.left,
        area.top,
        reads.left,
        reads.top,
        input.drawn.width,
        input.drawn.height,
      ]
      return passOver(
        input.region(reads),
        weights,
        RenderProgram.Convolve,
        uniforms,
        area,
      )
    },
  }
}

/**
 * A picture convolved with a kernel as libvips' conv convolves one in float
 * precision, as Sharp's convolve, mild blur and mild sharpen do
 * (`RenderProgram.Convolve`): premultiplied, the sums kept as floats, then
 * made straight. The same size; a region reads a kernel's reach around it.
 */
export function convolvedPicture(
  input: LevelPicture,
  kernel: Kernel,
): LevelPicture {
  return convolvePicture(
    input,
    weightsNode(kernel.weights, kernel.width, kernel.height),
    {
      width: kernel.width,
      height: kernel.height,
      scale: kernel.scale,
      offset: kernel.offset,
      separable: false,
    },
  )
}

/** A picture convolved with a float mask across, then down, as libvips' convsep does in float precision, in one pass. As `convolvedPicture` otherwise. */
export function separablyConvolvedPicture(
  input: LevelPicture,
  mask: SeparableMask,
): LevelPicture {
  const taps = mask.weights.length
  return convolvePicture(input, weightsNode(mask.weights, taps, 1), {
    width: taps,
    height: taps,
    scale: mask.scale,
    offset: 0,
    separable: true,
  })
}

/** One `RenderProgram.FixedConvolve` pass along a side. */
function fixedPass(
  input: LevelPicture,
  weights: ImageNode,
  mask: FixedPointMask,
  axis: Axis,
  encodings: { read: ColourEncoding; write: ColourEncoding },
): LevelPicture {
  const taps = mask.weights.length
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      checkArea(input.drawn, area)
      const output = spanOf(area, axis)
      const length = along(input.drawn, axis)
      const reads = kernelSpan(output, taps, length)
      const uniforms = [
        axis,
        mask.shift,
        encodings.read,
        encodings.write,
        output.start,
        reads.start,
        length,
        taps,
      ]
      return passOver(
        input.region(withSpan(area, axis, reads)),
        weights,
        RenderProgram.FixedConvolve,
        uniforms,
        area,
      )
    },
  }
}

/**
 * A picture blurred with a fixed-point mask as libvips' convsep blurs an
 * 8-bit one in integer precision, as Sharp's Gaussian blur does: across,
 * then down, premultiplied in whole levels between, straight again at the
 * end. The same size.
 */
export function fixedBlurredPicture(
  input: LevelPicture,
  mask: FixedPointMask,
): LevelPicture {
  const weights = weightsNode(mask.weights, mask.weights.length, 1)
  const across = fixedPass(input, weights, mask, Axis.Across, {
    read: ColourEncoding.Straight,
    write: ColourEncoding.Premultiplied,
  })
  return fixedPass(across, weights, mask, Axis.Down, {
    read: ColourEncoding.Premultiplied,
    write: ColourEncoding.Straight,
  })
}
