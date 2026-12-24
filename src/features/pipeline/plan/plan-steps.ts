import type { Canvas } from '@/features/pipeline/canvas'
import type { LayerSettings } from '@/features/pipeline/layer'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { Stroke } from '@/features/painting/stroke'
import type { LutInput } from '@/features/luts/lut-lookup'
import type { Mask } from '@/features/masks/mask'
import type { StepBlend } from '@/features/pipeline/step-blend'
import type { PortraitFocusSettings } from '@/features/portrait-focus/portrait-focus'

/**
 * What a plan hands the engine that draws it. An image is named by where it
 * is read from: a file on the server, an address in the browser. The planner
 * never reads it, so the same plan is made on both sides.
 */

/** A stroke with the digest of everything painted up to it, which names a checkpoint by content. */
export interface PaintStroke {
  stroke: Stroke
  digest: string
  /** For a stroke that applies a mask with library images, each image by source id, resolved to where it is read from (masks decision 15). */
  maskImages?: Readonly<Record<string, string>>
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

/** A mask layer for the engine (decision 2 of the masks to-do): the picture becomes transparent where the mask is black. The mask lies over `space`, the canvas, stretched over the picture when steps before it changed its size. */
export interface PlanMask {
  kind: 'mask'
  mask: Mask
  space: { width: number; height: number }
  /** Each library image the mask uses, by source id, resolved to where it is read from. */
  images: Readonly<Record<string, string>>
  /** The mask's painting's strokes, first to last, when it is painted. */
  painting?: ReadonlyArray<PaintStroke>
}

/** A step's own mask for the engine (masks decisions 3, 5 and 7): over the canvas, or following a layer's `placement` when it is a layer's unpinned mask. */
export interface PlanStepMask {
  mask: Mask
  canvas: { width: number; height: number }
  images: Readonly<Record<string, string>>
  painting?: ReadonlyArray<PaintStroke>
  placement?: LayerSettings
}

/** Steps whose result shows only where their mask does: the picture they make mixed with the picture before them by the mask. A step's own mask holds that step; a group's holds the group's steps. */
export interface PlanMasked {
  kind: 'masked'
  mask: PlanStepMask
  steps: ReadonlyArray<PlanEngineStep>
  /** The pipeline step each of `steps` comes from, in the same order. */
  stepIds: ReadonlyArray<string>
}

/** Steps clipped to a base (masks decision 14): the base drawn onto the picture, then the clipped steps, shown only where the base drawn alone on a transparent picture has pixels. */
export interface PlanClipped {
  kind: 'clipped'
  base: ReadonlyArray<PlanEngineStep>
  /** The pipeline step each of `base` comes from, in the same order. */
  baseStepIds: ReadonlyArray<string>
  steps: ReadonlyArray<PlanEngineStep>
  /** The pipeline step each of `steps` comes from, in the same order. */
  stepIds: ReadonlyArray<string>
}

/** The picture replaced by an image: an AI step's result where the picture before it is still needed, under a mask (masks decision 7). */
export interface PlanReplace {
  kind: 'replace'
  path: string
}

/** The picture blurred by depth (AI tools decision 26): `depth` is the saved depth, read from where it is stored and stretched over the picture. */
export interface PlanDepthBlur {
  kind: 'depth-blur'
  depth: string
  settings: PortraitFocusSettings
}

/** The picture looked up in a LUT, read from where it is stored, and blended over the picture before it. */
export interface PlanLut {
  kind: 'lut'
  lut: string
  input: LutInput
  blend?: StepBlend
}

/** A step a recipe holds: a colour step or a LUT. */
export type PlanRecipeStep = SharpStep | PlanLut

/** A LUT's recipe (LUT lab decision 11): its steps run in floating point, past 0 and 1 where they go there, and only the last one's result is rounded, so the picture shows what the baked LUT gives. */
export interface PlanRecipe {
  kind: 'recipe'
  steps: ReadonlyArray<PlanRecipeStep>
}

/** A Subject (AI) resize (AI tools decisions 57 and 59): Sharp's cover resize with `options`, its crop chosen by Attention inside the subject `matte` shows, read from where the matte is kept and stretched over the picture. */
export interface PlanSubjectResize {
  kind: 'subject-resize'
  options: Readonly<Record<string, unknown>>
  matte: string
}

/** One thing the engine does to the picture, in order. */
export type PlanEngineStep =
  | SharpStep
  | PlanLayer
  | PlanPicture
  | PlanScale
  | PlanMask
  | PlanMasked
  | PlanClipped
  | PlanReplace
  | PlanDepthBlur
  | PlanLut
  | PlanRecipe
  | PlanSubjectResize
