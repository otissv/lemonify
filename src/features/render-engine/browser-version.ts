import type { Lut } from '@/features/luts/lut'
import type { MaskPixels } from '@/features/masks/mask-coverage'
import type { Stroke } from '@/features/painting/stroke'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import type { BrowserStep } from '@/features/pipeline/plan/browser-plan'
import type {
  PlanBase,
  PlanEngineStep,
} from '@/features/pipeline/plan/plan-steps'
import type {
  LeveledPicture,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import type { StrokeDraw } from '@/features/render-engine/stroke-draws'

/** What a browser version draws with besides the picture as it stands. */
export interface DrawContext {
  /** The level the picture is drawn at: half the size at each (decision 27 of the browser preview to-do). */
  readonly level: number
  /** An image the browser draws from, such as a layer's image, from its tiles. */
  image(path: string): LeveledPicture
  /** A library image a mask reads, decoded from its preview copy for the shared mask code (masks decisions 9 and 23). */
  maskImage(path: string): MaskPixels
  /** A LUT a step looks colours up in, read from the server. */
  lut(path: string): Lut
  /** A picture of its own, drawn from `start` through `steps` at whatever level it is asked for. */
  picture(start: PlanBase, steps: ReadonlyArray<BrowserStep>): LeveledPicture
  /** The picture before the step at another level, for a step drawn at a finer level and then shrunk (decision 26). */
  before(level: number): LevelPicture
}

/**
 * How the browser engines draw one kind of step on the picture as it stands,
 * at the level it is drawn at: the picture with the step drawn on it, any
 * region of it on demand, or the picture as it stands when the step draws
 * nothing. Each step kind and Sharp operation gets one once every engine
 * passes its parity check (sections 5 and 6 of the browser preview to-do).
 */
export interface BrowserVersion {
  /**
   * Whether it draws a step with these options; a step it turns down is
   * drawn by the server (decision 31). It draws every step of its kind when
   * this is absent.
   */
  accepts?(step: PlanEngineStep): boolean
  draw(
    step: BrowserStep,
    input: LevelPicture,
    context: DrawContext,
  ): LevelPicture
}

/** How a stroke changes how far the painting it is on reaches (`paint-renderer.ts`). */
export const SurfaceGrowth = {
  /** Grows it to cover the stroke, as paint does. */
  Always: 'always',
  /** Grows it to cover the stroke only when the stroke meets what is painted, as a smudge does; otherwise the stroke does nothing. */
  WhereItMeets: 'where-it-meets',
  /** Never grows it, as the eraser does. */
  Never: 'never',
  /** Grows it to cover the stroke when what the stroke copies from (`source`) meets what is painted, as a clone or heal does; a stroke whose source is off the painting copies only transparency onto what the painting covers. */
  WhereItCopiesFrom: 'where-it-copies-from',
} as const

export type SurfaceGrowth = (typeof SurfaceGrowth)[keyof typeof SurfaceGrowth]

/** What a stroke reads of the painting as it draws. */
export const StrokeReach = {
  /** Only the pixel it changes, so any region of the painting is drawn on its own, as paint and the eraser are. */
  Local: 'local',
  /** Pixels along its path, carrying colour from one to the next, so the whole part it works on is drawn at once, as a smudge is. */
  Along: 'along',
  /** Only the pixel it changes, but drawn on its own over the whole part it works on, as a fill is, whose pixels are worked out on the CPU for that part at once. */
  Whole: 'whole',
} as const

export type StrokeReach = (typeof StrokeReach)[keyof typeof StrokeReach]

/** Where a stroke is drawn: the painting's scale, the part drawn, and how far the painting reaches, both in its pixels at that scale. */
export interface StrokePlace {
  scale: PaintScale
  /** The part of the painting the picture drawn on holds. */
  area: Box
  /** How far the painting reaches once the stroke has grown it. */
  surface: Box
}

/**
 * How the browser engines draw one stroke tool on a painted layer (decision
 * 24 of the browser preview to-do), as the server draws it. A tool without
 * one is drawn by the server, so moving a tool between the GPU and the
 * server is adding or removing its entry (decision 25).
 */
export type StrokeVersion = StrokeVersionBase &
  (
    | {
        readonly growth: Exclude<
          SurfaceGrowth,
          typeof SurfaceGrowth.WhereItCopiesFrom
        >
      }
    | {
        readonly growth: typeof SurfaceGrowth.WhereItCopiesFrom
        /** The pixels the stroke copies from at `scale`; undefined when none. */
        source(stroke: Stroke, scale: PaintScale): Box | undefined
      }
  )

/** What every stroke version says, whatever way it grows the painting. */
interface StrokeVersionBase {
  readonly reach: StrokeReach
  /** The pixels the stroke can change at `scale`; undefined when none. */
  box(stroke: Stroke, scale: PaintScale): Box | undefined
  /** The pixels the stroke reads and changes on a painting reaching as far as `surface`; undefined when none. */
  workArea(stroke: Stroke, scale: PaintScale, surface: Box): Box | undefined
  /** What the engine draws on the part of the painting `place.area` names, which an `Along` stroke's work area always is; undefined when it changes nothing there. */
  draw(stroke: Stroke, place: StrokePlace): StrokeDraw | undefined
}
