import type { PictureSize } from '@/features/pipeline/canvas'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PlanEngineStep } from '@/features/pipeline/plan/plan-steps'
import type {
  BrowserVersion,
  DrawContext,
} from '@/features/render-engine/browser-version'
import { isDefaultBlend } from '@/features/pipeline/step-blend'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { blendedPicture } from '@/features/render-engine/pictures/blended-picture'
import { levelSize } from '@/features/render-engine/pictures/level-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { resizedPicture } from '@/features/render-engine/pictures/resized-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { sharpOpSchema } from '@/lib/images/sharp/ops'
import { TILE_SIZE } from '@/lib/images/tile-pyramid'
import type { SharpOp } from '@/lib/images/sharp/ops'

type SharpOpName = SharpOp['op']

/**
 * The level a Sharp step is drawn at for a view at `level`: the view's
 * own, or a finer one whose picture is then shrunk to the view (decision 26
 * of the browser preview to-do), never finer than `finestLevel` allows
 * (decision 33).
 */
export type DrawLevel = (level: number) => number

/** At the view's level: drawn smaller, the step gives what the full-size picture shrunk would, near enough for decision 26's average. */
export const AT_THE_VIEW: DrawLevel = (level) => level

/** As near full size as fits (decisions 26 and 33): what the step does depends on pixels a smaller picture no longer has. */
export const NEAR_FULL_SIZE: DrawLevel = (level) => finestLevel(level)

/**
 * The coarsest level at which each distance, in full-size pixels, is a whole
 * number of pixels, so a step that moves the picture by them puts it where
 * the full-size picture shrunk would have it; no finer than `finestLevel`.
 */
export function alignedTo(distances: ReadonlyArray<number>): DrawLevel {
  return (level) => {
    let at = level
    while (
      at > finestLevel(level) &&
      distances.some((distance) => distance % 2 ** at !== 0)
    )
      at -= 1
    return at
  }
}

/** One level finer than the view, as a turned layer is (`turnedFinely`): resampling a picture drawn small blurs it more than shrinking a resampled one does. */
export const ONE_FINER: DrawLevel = (level) => Math.max(0, level - 1)

/** Blends that jump where a channel is empty or full, so a picture drawn smaller loses what they depend on. */
const HARD_BLENDS: ReadonlySet<StepBlend['mode']> = new Set([
  'colour-dodge',
  'colour-burn',
])

/** As near full size as fits for a blend that jumps (decision 26); undefined when the blend does not. */
export function blendLevel(
  blend: StepBlend | undefined,
): DrawLevel | undefined {
  return blend !== undefined && HARD_BLENDS.has(blend.mode)
    ? NEAR_FULL_SIZE
    : undefined
}

/** The level a step is drawn at: as near full size as fits with a blend that jumps (decision 26), else where its operation says, or at the view when it leaves the picture as it is. */
function drawLevel<Name extends SharpOpName>(
  drawing: SharpDrawing<Name>,
  op: SharpOpOf<Name>,
  blend: StepBlend | undefined,
  size: PictureSize,
): DrawLevel {
  const hard = blendLevel(blend)
  if (hard !== undefined) return hard
  return drawing.leaves(op) ? AT_THE_VIEW : drawing.drawsAt(op, size)
}

/** The options of one Sharp operation, as the server reads them. */
export type SharpOpOf<Name extends SharpOpName> = Extract<SharpOp, { op: Name }>

/** How the browser draws one Sharp operation, its options read as the server reads them. */
export interface SharpDrawing<Name extends SharpOpName> {
  /** The level it is drawn at for a view at a level, on a picture of `size` at full size; at most the view's, at least `finestLevel`'s. */
  drawsAt(op: SharpOpOf<Name>, size: PictureSize): DrawLevel
  /** Whether the browser draws it with these options as the server does; one it turns down is drawn by the server (decision 31 of the browser preview to-do). */
  accepts(op: SharpOpOf<Name>): boolean
  /** Whether it leaves the picture as it is with these options, as Sharp skips it; only its blend is drawn, at any level. */
  leaves(op: SharpOpOf<Name>): boolean
  /** The picture with the operation drawn on it, at the level the picture is drawn at. */
  draw(
    op: SharpOpOf<Name>,
    input: LevelPicture,
    context: DrawContext,
  ): LevelPicture
}

function isNamed<Name extends SharpOpName>(
  op: SharpOp,
  name: Name,
): op is SharpOpOf<Name> {
  return op.op === name
}

/** The step's options as the server reads them (`image-engine.ts`), or undefined when it is another step or Sharp would refuse them. */
function sharpOpOf<Name extends SharpOpName>(
  step: PlanEngineStep,
  name: Name,
): SharpOpOf<Name> | undefined {
  if (step.kind !== PipelineStepKind.Sharp || step.op !== name) return undefined
  const parsed = sharpOpSchema.safeParse({ ...step.options, op: step.op })
  if (!parsed.success || !isNamed(parsed.data, name)) return undefined
  return parsed.data
}

/**
 * The browser version of a Sharp operation: it reads a step's options as
 * the server does, turns down those `drawing` cannot match, and draws the
 * rest at the level `drawing` says. A step with a blend other than the
 * default has its result blended over the picture as it was, as the server
 * blends one (`blendPictures`).
 */
export function sharpVersion<Name extends SharpOpName>(
  name: Name,
  drawing: SharpDrawing<Name>,
): BrowserVersion {
  function accepted(step: PlanEngineStep): SharpOpOf<Name> | undefined {
    const op = sharpOpOf(step, name)
    return op !== undefined && drawing.accepts(op) ? op : undefined
  }
  return {
    accepts: (step) => accepted(step) !== undefined,
    draw(browserStep, input, context) {
      const { step, stepId } = browserStep
      const op = accepted(step)
      if (op === undefined || step.kind !== PipelineStepKind.Sharp) {
        throw new RenderPlanError(
          `${stepId} is not a ${name} step the browser draws.`,
        )
      }
      const { blend } = step
      return drawBlended(input, context, {
        stepId,
        blend,
        drawLevel: drawLevel(drawing, op, blend, input.size),
        draw: (picture, at) =>
          drawing.leaves(op) ? picture : drawing.draw(op, picture, at),
      })
    },
  }
}

/** A step that keeps the picture's size, so it can be blended over it. */
export interface BlendableStep {
  stepId: string
  blend: StepBlend | undefined
  drawLevel: DrawLevel
  draw(picture: LevelPicture, context: DrawContext): LevelPicture
}

/** Draws the step at its level, blended over the picture as it was when its blend says so, and shrinks a finer drawing to the view. */
export function drawBlended(
  input: LevelPicture,
  context: DrawContext,
  step: BlendableStep,
): LevelPicture {
  const { blend, stepId } = step
  const drawn = (picture: LevelPicture, at: DrawContext): LevelPicture => {
    const after = step.draw(picture, at)
    if (blend === undefined || isDefaultBlend(blend)) return after
    return blendedPicture(picture, after, blend)
  }
  const { level } = context
  const at = step.drawLevel(level)
  if (at > level || at < finestLevel(level)) {
    throw new RenderPlanError(
      `${stepId} is drawn at level ${at} for a view at level ${level}.`,
    )
  }
  if (at === level) return drawn(input, context)
  const finer = drawn(context.before(at), atLevel(context, at))
  return resizedPicture(finer, levelSize(finer.size, level))
}

/** The largest side of the region a step drawn finer than the view reads (decision 33 of the browser preview to-do). */
export const FINER_REGION_LIMIT = 4096

/** How many levels finer than the view such a step is drawn at most: a tile of the view, that many times doubled, fits the limit. */
const FINER_LEVELS = Math.floor(Math.log2(FINER_REGION_LIMIT / TILE_SIZE))

/** The finest level a step that cannot be drawn smaller is drawn at for a view at `level`: full size, or as near it as fits (decision 33). */
export function finestLevel(level: number): number {
  return Math.max(0, level - FINER_LEVELS)
}

/** The context of a step drawn at another level. */
function atLevel(context: DrawContext, level: number): DrawContext {
  return {
    level,
    image: (path) => context.image(path),
    maskImage: (path) => context.maskImage(path),
    lut: (path) => context.lut(path),
    picture: (start, steps) => context.picture(start, steps),
    before: (level) => context.before(level),
  }
}
