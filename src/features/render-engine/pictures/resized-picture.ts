import { nodeKey } from '@/features/render-engine/passes/node-key'
import {
  LANCZOS_REACH,
  lanczosMask,
} from '@/features/render-engine/pictures/lanczos-mask'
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
import type { RenderNode } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type { TextureSize } from '@/features/render-engine/renderer'

/** libvips box shrinks first by half of the length over the length asked for, whole, when that is more than one. */
const BOX_SHARE = 2
/** Catmull-Rom reads the pixel before the one under its centre and the two after it. */
const CATMULL_BEFORE = 1
const CATMULL_AFTER = 2
/** A pixel more each side than the filter reaches, so the GPU's rounding of where a filter starts never reads past the texture. */
const MARGIN = 1

/** A pass along one side: a box shrink or a lanczos3 shrink. */
interface OneSidedStage {
  program: typeof RenderProgram.BoxShrink | typeof RenderProgram.Resample
  axis: Axis
  factor: number
  size: TextureSize
  /** For a lanczos3 pass, how far libvips moves where it samples to keep a picture whose size it rounded centred, in input pixels. */
  offset: number
}

/** The one pass that enlarges both sides, as libvips' affine does. */
interface EnlargeStage {
  program: typeof RenderProgram.Enlarge
  factors: Shrink
  size: TextureSize
}

type Stage = OneSidedStage | EnlargeStage

/** libvips' shift of a shrink whose output length was rounded: half what the input is longer than the output times the factor. */
function centring(
  inputLength: number,
  outputLength: number,
  factor: number,
): number {
  return (inputLength - outputLength * factor) / 2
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

/** How much each side shrinks: its length in over its length out, or what libvips is told when it is told a scale rather than a size. */
export interface Shrink {
  across: number
  down: number
}

function shrinkAlong(shrink: Shrink, axis: Axis): number {
  return axis === Axis.Down ? shrink.down : shrink.across
}

/** The stages that shrink one side: a box shrink when it shrinks a lot, then lanczos3 by what is left of the factor, centred by the exact length the box leaves, which is not whole when the box does not divide the length. */
function shrinkStages(
  from: TextureSize,
  to: TextureSize,
  axis: Axis,
  factor: number,
): { stages: OneSidedStage[]; size: TextureSize } {
  const length = along(from, axis)
  const target = along(to, axis)
  const stages: OneSidedStage[] = []
  let size = from
  const box = Math.floor(length / target / BOX_SHARE)
  if (box > 1) {
    size = withLength(size, axis, Math.ceil(length / box))
    stages.push({
      program: RenderProgram.BoxShrink,
      axis,
      factor: box,
      size,
      offset: 0,
    })
  }
  const reduce = box > 1 ? factor / box : factor
  const left = box > 1 ? length / box : length
  size = withLength(size, axis, target)
  stages.push({
    program: RenderProgram.Resample,
    axis,
    factor: reduce,
    size,
    offset: centring(left, target, reduce),
  })
  return { stages, size }
}

/** The stages of a resize, in the order libvips does them: each side that shrinks, down first, then, when either side grows, both sides at once with Catmull-Rom, a side that keeps its length by a factor of 1. */
function resizeStages(
  from: TextureSize,
  to: TextureSize,
  shrink: Shrink,
): Stage[] {
  const stages: Stage[] = []
  let size = from
  for (const axis of [Axis.Down, Axis.Across]) {
    if (along(to, axis) >= along(size, axis)) continue
    const shrunk = shrinkStages(size, to, axis, shrinkAlong(shrink, axis))
    stages.push(...shrunk.stages)
    size = shrunk.size
  }
  const grows = to.width > size.width || to.height > size.height
  if (!grows) return stages
  const factors = {
    across: size.width === to.width ? 1 : shrink.across,
    down: size.height === to.height ? 1 : shrink.down,
  }
  stages.push({ program: RenderProgram.Enlarge, factors, size: to })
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
function inputSpan(
  stage: OneSidedStage,
  output: Span,
  inputLength: number,
): Span {
  const { factor } = stage
  if (stage.program === RenderProgram.BoxShrink) {
    return inside(
      { start: output.start * factor, end: output.end * factor },
      inputLength,
    )
  }
  const centre = (place: number) => (place + 0.5) * factor - 0.5 + stage.offset
  const reach = LANCZOS_REACH * factor
  return inside(
    {
      start: Math.ceil(centre(output.start) - reach) - MARGIN,
      end: Math.floor(centre(output.end - 1) + reach) + MARGIN + 1,
    },
    inputLength,
  )
}

/** The input pixels an enlarge reads along one side for output pixels `start` to `end`, as its shader picks them, a pixel more each side. */
function enlargeSpan(factor: number, output: Span, inputLength: number): Span {
  const centre = (place: number) => place * factor - 0.5
  return inside(
    {
      start: Math.floor(centre(output.start)) - CATMULL_BEFORE - MARGIN,
      end: Math.floor(centre(output.end - 1)) + CATMULL_AFTER + MARGIN + 1,
    },
    inputLength,
  )
}

function inside(span: Span, length: number): Span {
  return { start: Math.max(0, span.start), end: Math.min(length, span.end) }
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

/** A pass's node over the region of the picture before it that it reads, and any more pictures its program reads after it. */
function passOver(
  before: DrawnRegion,
  program: RenderProgram,
  uniforms: number[],
  area: Area,
  more: ReadonlyArray<RenderNode> = [],
): DrawnRegion {
  const key = nodeKey(
    before.drawn.key,
    program,
    uniforms.join(','),
    areaName(area),
  )
  return {
    nodes: [
      ...before.nodes,
      ...more,
      {
        kind: RenderNodeKind.Pass,
        key,
        program,
        inputs: [before.drawn.key, ...more.map((node) => node.key)],
        uniforms,
        width: area.width,
        height: area.height,
      },
    ],
    drawn: { key, width: area.width, height: area.height },
  }
}

/** The enlarging pass over the picture before it: a region of it reads the part of that picture its four by four samples reach. */
function enlargePicture(
  input: LevelPicture,
  stage: EnlargeStage,
  read: ColourEncoding,
  write: ColourEncoding,
): LevelPicture {
  return {
    size: input.size,
    drawn: stage.size,
    region(area) {
      checkArea(stage.size, area)
      const across = enlargeSpan(
        stage.factors.across,
        spanOf(area, Axis.Across),
        input.drawn.width,
      )
      const down = enlargeSpan(
        stage.factors.down,
        spanOf(area, Axis.Down),
        input.drawn.height,
      )
      const reads = {
        left: across.start,
        top: down.start,
        width: across.end - across.start,
        height: down.end - down.start,
      }
      const uniforms = [
        stage.factors.across,
        stage.factors.down,
        read,
        write,
        area.left,
        area.top,
        reads.left,
        reads.top,
        input.drawn.width,
        input.drawn.height,
      ]
      return passOver(
        input.region(reads),
        RenderProgram.Enlarge,
        uniforms,
        area,
      )
    },
  }
}

/** The lanczos mask of a shrink's output pixels `output`, read from `readsStart`, as an image the pass reads after its picture. */
function maskNode(
  stage: OneSidedStage,
  output: Span,
  readsStart: number,
): RenderNode {
  return {
    kind: RenderNodeKind.Image,
    key: nodeKey(
      'lanczos-mask',
      String(stage.factor),
      String(stage.offset),
      String(output.start),
      String(output.end),
      String(readsStart),
    ),
    source: {
      kind: PixelSourceKind.Pixels,
      pixels: lanczosMask(stage.factor, stage.offset, output, readsStart),
    },
  }
}

/** One pass along a side over the picture before it: a region of it reads the part of that picture its filter reaches. */
function stagePicture(
  input: LevelPicture,
  stage: OneSidedStage,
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
      const uniforms: number[] = [
        stage.axis,
        stage.factor,
        read,
        write,
        output.start,
        reads.start,
        inputLength,
      ]
      const more =
        stage.program === RenderProgram.Resample
          ? [maskNode(stage, output, reads.start)]
          : []
      return passOver(before, stage.program, uniforms, area, more)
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
  const shrink = {
    across: input.drawn.width / size.width,
    down: input.drawn.height / size.height,
  }
  return resampledPicture(input, size, shrink, output)
}

/**
 * The picture stretched to the size `like` is drawn at, as the server
 * stretches the picture before steps that changed its size so the two can be
 * mixed pixel for pixel (Sharp's resize with fit fill); the picture itself
 * when it is already that size.
 */
export function stretchedLike(
  picture: LevelPicture,
  like: LevelPicture,
): LevelPicture {
  if (
    picture.drawn.width === like.drawn.width &&
    picture.drawn.height === like.drawn.height
  )
    return picture
  return { ...resizedPicture(picture, like.drawn), size: like.size }
}

/**
 * A picture resampled to `size` by the shrink libvips is told for each side,
 * as Sharp's resize tells it a scale worked out from the size asked for
 * (`ResolveShrink`), which the size it gives is rounded from. As
 * `resizedPicture` otherwise.
 */
export function resampledPicture(
  input: LevelPicture,
  size: TextureSize,
  shrink: Shrink,
  output: ColourEncoding = ColourEncoding.Straight,
): LevelPicture {
  const stages = resizeStages(input.drawn, size, shrink)
  let picture = input
  for (const [index, stage] of stages.entries()) {
    const first = index === 0
    const last = index === stages.length - 1
    const read = first ? ColourEncoding.Straight : ColourEncoding.Premultiplied
    const write = last ? output : ColourEncoding.Premultiplied
    picture =
      stage.program === RenderProgram.Enlarge
        ? enlargePicture(picture, stage, read, write)
        : stagePicture(picture, stage, read, write)
  }
  return picture
}
