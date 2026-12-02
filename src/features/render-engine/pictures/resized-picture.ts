import { nodeKey } from '@/features/render-engine/passes/node-key'
import {
  areaName,
  checkArea,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import {
  Axis,
  ColourEncoding,
  RenderProgram,
} from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { TextureSize } from '@/features/render-engine/renderer'

/** libvips box shrinks first by half the factor, whole, when that is more than one. */
const BOX_SHARE = 2
/** How far lanczos3 reaches each side, in input pixels at a factor of one. */
const LANCZOS_REACH = 3
/** Catmull-Rom reads the pixel before the one under its centre and the two after it. */
const CATMULL_BEFORE = 1
const CATMULL_AFTER = 2
/** A pixel more each side than the filter reaches, so the GPU's rounding of where a filter starts never reads past the texture. */
const MARGIN = 1

interface Stage {
  program: RenderProgram
  axis: Axis
  factor: number
  size: TextureSize
}

function along(size: TextureSize, axis: Axis): number {
  return axis === Axis.Down ? size.height : size.width
}

function withLength(
  size: TextureSize,
  axis: Axis,
  length: number,
): TextureSize {
  return axis === Axis.Down
    ? { width: size.width, height: length }
    : { width: length, height: size.height }
}

/** The stages that shrink one side: a box shrink when the factor is large, then lanczos3 by what is left of it. */
function shrinkStages(
  from: TextureSize,
  to: TextureSize,
  axis: Axis,
): { stages: Stage[]; size: TextureSize } {
  const length = along(from, axis)
  const target = along(to, axis)
  const factor = length / target
  const stages: Stage[] = []
  let size = from
  const box = Math.floor(factor / BOX_SHARE)
  if (box > 1) {
    size = withLength(size, axis, Math.ceil(length / box))
    stages.push({ program: RenderProgram.BoxShrink, axis, factor: box, size })
  }
  size = withLength(size, axis, target)
  stages.push({
    program: RenderProgram.Resample,
    axis,
    factor: box > 1 ? factor / box : factor,
    size,
  })
  return { stages, size }
}

/** The stages of a resize, in the order libvips does them: each side that shrinks, down first, then, when either side grows, both sides with Catmull-Rom. */
function resizeStages(from: TextureSize, to: TextureSize): Stage[] {
  const stages: Stage[] = []
  let size = from
  for (const axis of [Axis.Down, Axis.Across]) {
    if (along(to, axis) >= along(size, axis)) continue
    const shrunk = shrinkStages(size, to, axis)
    stages.push(...shrunk.stages)
    size = shrunk.size
  }
  const grows = to.width > size.width || to.height > size.height
  if (!grows) return stages
  for (const axis of [Axis.Down, Axis.Across]) {
    const factor = along(size, axis) / along(to, axis)
    size = withLength(size, axis, along(to, axis))
    stages.push({ program: RenderProgram.Resample, axis, factor, size })
  }
  return stages
}

/** A run of pixels along one side: from `start`, up to but not including `end`. */
interface Span {
  start: number
  end: number
}

/**
 * The input pixels a stage reads for output pixels `start` to `end`, as its
 * shader picks them, a pixel more each side, inside the input picture.
 */
function inputSpan(stage: Stage, output: Span, inputLength: number): Span {
  const { factor } = stage
  const last = output.end - 1
  let span: Span
  if (stage.program === RenderProgram.BoxShrink) {
    span = { start: output.start * factor, end: output.end * factor }
  } else if (factor > 1) {
    const centre = (place: number) => (place + 0.5) * factor - 0.5
    const reach = LANCZOS_REACH * factor
    span = {
      start: Math.ceil(centre(output.start) - reach) - MARGIN,
      end: Math.floor(centre(last) + reach) + MARGIN + 1,
    }
  } else {
    const centre = (place: number) => place * factor - 0.5
    span = {
      start: Math.floor(centre(output.start)) - CATMULL_BEFORE - MARGIN,
      end: Math.floor(centre(last)) + CATMULL_AFTER + MARGIN + 1,
    }
  }
  return {
    start: Math.max(0, span.start),
    end: Math.min(inputLength, span.end),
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

/** One stage over the picture before it: a region of it reads the part of that picture its filter reaches. */
function stagePicture(
  input: LevelPicture,
  stage: Stage,
  read: ColourEncoding,
  write: ColourEncoding,
): LevelPicture {
  return {
    size: input.size,
    drawn: stage.size,
    region(area) {
      checkArea(stage.size, area)
      const output = spanOf(area, stage.axis)
      const inputLength = along(input.drawn, stage.axis)
      const reads = inputSpan(stage, output, inputLength)
      const before = input.region(withSpan(area, stage.axis, reads))
      const uniforms = [
        stage.axis,
        stage.factor,
        read,
        write,
        output.start,
        reads.start,
        inputLength,
      ]
      const key = nodeKey(
        before.drawn.key,
        stage.program,
        uniforms.join(','),
        areaName(area),
      )
      return {
        nodes: [
          ...before.nodes,
          {
            kind: RenderNodeKind.Pass,
            key,
            program: stage.program,
            inputs: [before.drawn.key],
            uniforms,
            width: area.width,
            height: area.height,
          },
        ],
        drawn: { key, width: area.width, height: area.height },
      }
    },
  }
}

/**
 * A picture resized as Sharp's resize with fit fill does (libvips):
 * premultiplied by alpha from the first pass to the last, each pass kept in
 * whole 8-bit levels as libvips keeps each, and straight again at the end
 * unless `output` keeps it premultiplied for a pass after it in the same
 * Sharp pipeline. The picture itself when it is already the size.
 */
export function resizedPicture(
  input: LevelPicture,
  size: TextureSize,
  output: ColourEncoding = ColourEncoding.Straight,
): LevelPicture {
  const stages = resizeStages(input.drawn, size)
  let picture = input
  for (const [index, stage] of stages.entries()) {
    const first = index === 0
    const last = index === stages.length - 1
    picture = stagePicture(
      picture,
      stage,
      first ? ColourEncoding.Straight : ColourEncoding.Premultiplied,
      last ? output : ColourEncoding.Premultiplied,
    )
  }
  return picture
}
