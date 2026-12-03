import type { PictureSize } from '@/features/pipeline/canvas'
import type { Point } from '@/features/pipeline/layer-geometry'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import { filledRegion } from '@/features/render-engine/pictures/fill-picture'
import type { FillColour } from '@/features/render-engine/pictures/fill-picture'
import {
  areaName,
  checkArea,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import { ExtendMode, RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { TextureSize } from '@/features/render-engine/renderer'

/** Quarter turns clockwise. */
export type QuarterTurns = 0 | 1 | 2 | 3

/**
 * How a picture is moved (`RenderProgram.Move`): turned by quarter turns,
 * then flipped and flopped, then placed in a picture of its own size,
 * extended past its edges as `extend` says.
 */
export interface Move {
  /** The moved picture's size at full size. */
  size: PictureSize
  /** Its size at the level it is drawn at. */
  drawn: TextureSize
  /** Where the turned picture's top left pixel lands, in the moved picture's pixels at that level; may be off it. */
  at: Point
  turns: QuarterTurns
  /** Top to bottom. */
  flip: boolean
  /** Left to right. */
  flop: boolean
  extend: ExtendMode
  background: FillColour
}

/** A run of pixels along one side: from `start` up to but not including `end`. */
interface Span {
  start: number
  end: number
}

/** The pixels of a side `length` long that a run reads, as the extend mode brings it inside; undefined when it reads none. */
function readSpan(
  span: Span,
  length: number,
  extend: ExtendMode,
): Span | undefined {
  const inside = span.start >= 0 && span.end <= length
  if (inside) return span
  switch (extend) {
    case ExtendMode.Background: {
      const start = Math.max(span.start, 0)
      const end = Math.min(span.end, length)
      return end > start ? { start, end } : undefined
    }
    case ExtendMode.Copy: {
      const last = length - 1
      const start = Math.min(Math.max(span.start, 0), last)
      return { start, end: Math.min(Math.max(span.end - 1, 0), last) + 1 }
    }
    case ExtendMode.Repeat:
    case ExtendMode.Mirror:
      return { start: 0, end: length }
  }
}

function mirrored(span: Span, length: number): Span {
  return { start: length - span.end, end: length - span.start }
}

/** The input's spans across and down under spans of the turned picture. */
function unturnedSpans(
  across: Span,
  down: Span,
  input: TextureSize,
  turns: QuarterTurns,
): [Span, Span] {
  switch (turns) {
    case 0:
      return [across, down]
    case 1:
      return [down, mirrored(across, input.height)]
    case 2:
      return [mirrored(across, input.width), mirrored(down, input.height)]
    case 3:
      return [mirrored(down, input.width), across]
  }
}

/** The input's pixels under a part of the turned picture, as `RenderProgram.Move` turns it back. */
function unturned(
  across: Span,
  down: Span,
  input: TextureSize,
  turns: QuarterTurns,
): Area {
  const [x, y] = unturnedSpans(across, down, input, turns)
  return {
    left: x.start,
    top: y.start,
    width: x.end - x.start,
    height: y.end - y.start,
  }
}

/** The part of the input a region of the moved picture reads, or undefined when it shows only the background. */
function readArea(
  area: Area,
  input: TextureSize,
  move: Move,
): Area | undefined {
  const turned =
    move.turns % 2 === 1 ? { width: input.height, height: input.width } : input
  const across = readSpan(
    {
      start: area.left - move.at.left,
      end: area.left + area.width - move.at.left,
    },
    turned.width,
    move.extend,
  )
  const down = readSpan(
    {
      start: area.top - move.at.top,
      end: area.top + area.height - move.at.top,
    },
    turned.height,
    move.extend,
  )
  if (across === undefined || down === undefined) return undefined
  return unturned(
    move.flop ? mirrored(across, turned.width) : across,
    move.flip ? mirrored(down, turned.height) : down,
    input,
    move.turns,
  )
}

/**
 * A picture moved whole pixels at a time, as libvips' rot, flip,
 * extract_area and embed move one (Sharp's rotate by quarter turns, flip,
 * flop, extract and extend): each region reads only the part of the picture
 * it shows, and a region that shows only the background reads nothing.
 */
export function movedPicture(input: LevelPicture, move: Move): LevelPicture {
  return {
    size: move.size,
    drawn: move.drawn,
    region(area) {
      checkArea(move.drawn, area)
      const reads = readArea(area, input.drawn, move)
      if (reads === undefined) return filledRegion(area, move.background)
      const before = input.region(reads)
      const uniforms = [
        area.left,
        area.top,
        move.at.left,
        move.at.top,
        input.drawn.width,
        input.drawn.height,
        reads.left,
        reads.top,
        move.turns,
        move.flip ? 1 : 0,
        move.flop ? 1 : 0,
        move.extend,
        ...move.background,
      ]
      const key = nodeKey(
        before.drawn.key,
        RenderProgram.Move,
        uniforms.join(','),
        areaName(area),
      )
      return {
        nodes: [
          ...before.nodes,
          {
            kind: RenderNodeKind.Pass,
            key,
            program: RenderProgram.Move,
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
