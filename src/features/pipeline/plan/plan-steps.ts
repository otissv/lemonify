import type { Canvas } from '@/features/pipeline/canvas'
import type { LayerSettings } from '@/features/pipeline/layer'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { Stroke } from '@/features/painting/stroke'

/**
 * What a plan hands the engine that draws it. An image is named by where it
 * is read from: a file on the server, an address in the browser. The planner
 * never reads it, so the same plan is made on both sides.
 */

/** A stroke with the digest of everything painted up to it, which names a checkpoint by content. */
export interface PaintStroke {
  stroke: Stroke
  digest: string
}

/** What a picture starts from: an image, or a blank canvas. */
export type PlanBase =
  | { kind: 'file'; path: string }
  | { kind: 'canvas'; canvas: Canvas }

/** A layer with its image resolved to where it is read from, and its painting's strokes when it has one. An empty layer has no image. */
export interface PlanLayer extends LayerSettings {
  kind: 'layer'
  path?: string
  /** The painting's strokes, first to last; absent or empty when the layer is not painted. */
  painting?: ReadonlyArray<PaintStroke>
}

/** A picture of its own, placed over the canvas like a layer: `steps` act on `input` only, and the result is drawn with the layer settings. */
export interface PlanPicture extends LayerSettings {
  kind: 'embedded-document'
  input: PlanBase
  steps: ReadonlyArray<PlanEngineStep>
}

/** The picture scaled by a factor, keeping its proportions: the stand-in of an AI tool that changes the size, such as upscale (decision 7 of the browser preview to-do). */
export interface PlanScale {
  kind: 'scale'
  factor: number
}

/** One thing the engine does to the picture, in order. */
export type PlanEngineStep = SharpStep | PlanLayer | PlanPicture | PlanScale
