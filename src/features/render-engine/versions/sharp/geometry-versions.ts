import type { PictureSize } from '@/features/pipeline/canvas'
import type { Point } from '@/features/pipeline/layer-geometry'
import type { BrowserVersion } from '@/features/render-engine/browser-version'
import { SEE_THROUGH } from '@/features/render-engine/pictures/fill-picture'
import type { FillColour } from '@/features/render-engine/pictures/fill-picture'
import { levelSize } from '@/features/render-engine/pictures/level-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { movedPicture } from '@/features/render-engine/pictures/moved-picture'
import type {
  Move,
  QuarterTurns,
} from '@/features/render-engine/pictures/moved-picture'
import { resampledPicture } from '@/features/render-engine/pictures/resized-picture'
import type { Shrink } from '@/features/render-engine/pictures/resized-picture'
import {
  rotatedPicture,
  turnedSize,
} from '@/features/render-engine/pictures/rotated-picture'
import { ColourEncoding, ExtendMode } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  resizeLayout,
  resizeMatches,
} from '@/features/render-engine/versions/sharp/resize-layout'
import { sharpBackground } from '@/features/render-engine/versions/sharp/sharp-colour'
import {
  alignedTo,
  NEAR_FULL_SIZE,
  AT_THE_VIEW,
  ONE_FINER,
  sharpVersion,
} from '@/features/render-engine/versions/sharp/sharp-step-version'
import type { SharpOpOf } from '@/features/render-engine/versions/sharp/sharp-step-version'
import type { SharpOp } from '@/lib/images/sharp/ops'
import { PERCENT } from '@/lib/numbers'

/** Sharp's black, the background of a rotate or extend that names none. */
const OPAQUE_BLACK: FillColour = [0, 0, 0, 1]
const QUARTER_TURN = 90
const TURNS_IN_A_WHOLE_TURN = 4

/** A picture that shows `picture` as a picture of `size` at full size. */
function withSize(picture: LevelPicture, size: PictureSize): LevelPicture {
  return { size, drawn: picture.drawn, region: (area) => picture.region(area) }
}

/** A distance in full-size pixels at a level: halved at each, toward zero, so a place inside a picture stays inside it. */
function atLevel(distance: number, level: number): number {
  const scaled = Math.trunc(distance / 2 ** level)
  return scaled === 0 ? 0 : scaled
}

function pointAtLevel(point: Point, level: number): Point {
  return { left: atLevel(point.left, level), top: atLevel(point.top, level) }
}

function moveOf(
  input: LevelPicture,
  level: number,
  changes: Partial<Move> & Pick<Move, 'size'>,
): LevelPicture {
  return movedPicture(input, {
    drawn: levelSize(changes.size, level),
    at: { left: 0, top: 0 },
    turns: 0,
    flip: false,
    flop: false,
    extend: ExtendMode.Background,
    background: SEE_THROUGH,
    ...changes,
  })
}

/** A colour option as Sharp reads it, black when it names none; undefined when the browser does not read it as Sharp does. */
function backgroundOf(value: unknown): FillColour | undefined {
  return value === undefined ? OPAQUE_BLACK : sharpBackground(value)
}

const flipVersion = sharpVersion('flip', {
  drawsAt: () => AT_THE_VIEW,
  accepts: () => true,
  leaves: (op) => op.enabled === false,
  draw: (_op, input, { level }) =>
    moveOf(input, level, { size: input.size, flip: true }),
})

const flopVersion = sharpVersion('flop', {
  drawsAt: () => AT_THE_VIEW,
  accepts: () => true,
  leaves: (op) => op.enabled === false,
  draw: (_op, input, { level }) =>
    moveOf(input, level, { size: input.size, flop: true }),
})

/** Quarter turns clockwise for an angle Sharp turns by whole pixels (a whole number of quarters), else undefined. */
function quarterTurns(angle: number): QuarterTurns | undefined {
  if (!Number.isInteger(angle) || angle % QUARTER_TURN !== 0) return undefined
  const quarters =
    (((angle / QUARTER_TURN) % TURNS_IN_A_WHOLE_TURN) + TURNS_IN_A_WHOLE_TURN) %
    TURNS_IN_A_WHOLE_TURN
  return quarters === 1 || quarters === 2 || quarters === 3 ? quarters : 0
}

function turnedByQuarters(
  input: LevelPicture,
  level: number,
  turns: QuarterTurns,
): LevelPicture {
  const size =
    turns % 2 === 1
      ? { width: input.size.height, height: input.size.width }
      : input.size
  return moveOf(input, level, { size, turns })
}

/** Rotate by `angle`: by whole pixels for quarter turns, else as libvips turns a picture on its background; no angle orients it by its EXIF, which a step's picture has none of. */
const rotateVersion = sharpVersion('rotate', {
  drawsAt: (op) =>
    op.angle === undefined || quarterTurns(op.angle) !== undefined
      ? AT_THE_VIEW
      : ONE_FINER,
  accepts: (op) =>
    op.angle === undefined ||
    quarterTurns(op.angle) !== undefined ||
    backgroundOf(op.background) !== undefined,
  leaves: (op) => op.angle === undefined || quarterTurns(op.angle) === 0,
  draw(op, input, { level }) {
    const angle = op.angle ?? 0
    const turns = quarterTurns(angle)
    if (turns !== undefined) return turnedByQuarters(input, level, turns)
    const background = backgroundOf(op.background)
    if (background === undefined)
      throw new RenderPlanError(
        'The browser does not read this rotate’s background.',
      )
    return withSize(
      rotatedPicture(input, angle, ColourEncoding.Straight, background),
      turnedSize(input.size, angle),
    )
  },
})

/** Extract: the region, which must lie inside the picture, as Sharp refuses one that does not. */
const extractVersion = sharpVersion('extract', {
  drawsAt: (op) => alignedTo([op.left, op.top]),
  accepts: () => true,
  leaves: () => false,
  draw(op, input, { level }) {
    const inside =
      op.left + op.width <= input.size.width &&
      op.top + op.height <= input.size.height
    if (!inside) {
      throw new RenderPlanError(
        `extract ${op.width}x${op.height} at ${op.left},${op.top} reaches past a picture of ${input.size.width}x${input.size.height}.`,
      )
    }
    const size = { width: op.width, height: op.height }
    const at = pointAtLevel({ left: -op.left, top: -op.top }, level)
    return moveOf(input, level, { size, at, extend: ExtendMode.Copy })
  },
})

const EXTEND_MODES: Readonly<
  Record<NonNullable<SharpOpOf<'extend'>['extendWith']>, ExtendMode>
> = {
  background: ExtendMode.Background,
  copy: ExtendMode.Copy,
  repeat: ExtendMode.Repeat,
  mirror: ExtendMode.Mirror,
}

const extendVersion = sharpVersion('extend', {
  drawsAt: (op) =>
    op.extendWith === 'repeat'
      ? NEAR_FULL_SIZE
      : alignedTo([op.left ?? 0, op.top ?? 0]),
  accepts: (op) => backgroundOf(op.background) !== undefined,
  leaves: (op) =>
    (op.top ?? 0) + (op.left ?? 0) + (op.bottom ?? 0) + (op.right ?? 0) === 0,
  draw(op, input, { level }) {
    const background = backgroundOf(op.background)
    if (background === undefined)
      throw new RenderPlanError(
        'The browser does not read this extend’s background.',
      )
    const { top = 0, left = 0, bottom = 0, right = 0 } = op
    const size = {
      width: input.size.width + left + right,
      height: input.size.height + top + bottom,
    }
    const at = pointAtLevel({ left, top }, level)
    return moveOf(input, level, {
      size,
      at,
      extend: EXTEND_MODES[op.extendWith ?? 'background'],
      background,
    })
  },
})

/** How much a picture shrinks to `size` each side, at full size. */
function shrinkTo(from: PictureSize, size: PictureSize): Shrink {
  return { across: from.width / size.width, down: from.height / size.height }
}

/** The picture resampled to `size` at full size by the shrink libvips is told, at the level it is drawn at, as Sharp's resize does. */
function resampled(
  input: LevelPicture,
  size: PictureSize,
  shrink: Shrink,
  level: number,
): LevelPicture {
  const same =
    size.width === input.size.width && size.height === input.size.height
  if (same) return input
  return withSize(resampledPicture(input, levelSize(size, level), shrink), size)
}

const resizeVersion = sharpVersion('resize', {
  drawsAt(op, size) {
    const layout = resizeLayout(size, op)
    return layout === undefined
      ? AT_THE_VIEW
      : alignedTo([layout.at.left, layout.at.top])
  },
  accepts: (op) => resizeMatches(op),
  leaves: () => false,
  draw(op, input, { level }) {
    const layout = resizeLayout(input.size, op)
    if (layout === undefined)
      throw new RenderPlanError(
        'The browser does not lay out this resize as Sharp does.',
      )
    const resized =
      layout.resized === undefined
        ? input
        : resampled(input, layout.resized, layout.shrink, level)
    const { output } = layout
    if (
      output.width === resized.size.width &&
      output.height === resized.size.height
    )
      return resized
    const embeds =
      output.width > resized.size.width || output.height > resized.size.height
    const extend = embeds ? ExtendMode.Background : ExtendMode.Copy
    return moveOf(resized, level, {
      size: output,
      at: pointAtLevel(layout.at, level),
      extend,
      background: layout.background,
    })
  },
})

function scaledSide(side: number, factor: number): number {
  return Math.max(1, Math.round(side * factor))
}

const scaleVersion = sharpVersion('scale', {
  drawsAt: () => AT_THE_VIEW,
  accepts: () => true,
  leaves: () => false,
  draw(op, input, { level }) {
    const size = {
      width: scaledSide(input.size.width, op.percent / PERCENT),
      height: scaledSide(
        input.size.height,
        (op.verticalPercent ?? op.percent) / PERCENT,
      ),
    }
    return resampled(input, size, shrinkTo(input.size, size), level)
  },
})

/** The Sharp geometry steps the browser draws (section 6 of the browser preview to-do). */
export const SHARP_GEOMETRY_VERSIONS: Readonly<
  Partial<Record<SharpOp['op'], BrowserVersion>>
> = {
  resize: resizeVersion,
  scale: scaleVersion,
  extract: extractVersion,
  extend: extendVersion,
  rotate: rotateVersion,
  flip: flipVersion,
  flop: flopVersion,
}

/** The stand-in of an AI tool that changes the size (decision 7): the picture scaled by the tool's factor, as the server scales it. */
export const AI_STAND_IN_VERSION: BrowserVersion = {
  draw(step, input, { level }) {
    if (step.step.kind !== 'scale')
      throw new RenderPlanError(`${step.stepId} is not a stand-in that scales.`)
    const { factor } = step.step
    const size = {
      width: scaledSide(input.size.width, factor),
      height: scaledSide(input.size.height, factor),
    }
    return resampled(input, size, shrinkTo(input.size, size), level)
  },
}
