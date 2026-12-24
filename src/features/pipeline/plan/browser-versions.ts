import type { StrokeTool } from '@/features/painting/stroke'
import type {
  BrowserVersion,
  StrokeVersion,
} from '@/features/render-engine/browser-version'
import {
  MASK_LAYER_VERSION,
  PIXEL_LAYER_VERSION,
  PICTURE_VERSION,
  CLIP_VERSION,
  STEP_MASK_VERSION,
} from '@/features/render-engine/versions/layer-versions'
import { LUT_VERSION } from '@/features/render-engine/versions/lut-version'
import { RECIPE_VERSION } from '@/features/render-engine/versions/recipe-version'
import { SHARP_COLOUR_VERSIONS } from '@/features/render-engine/versions/sharp/colour-versions'
import { SHARP_FILTER_VERSIONS } from '@/features/render-engine/versions/sharp/filter-versions'
import {
  AI_STAND_IN_VERSION,
  SHARP_GEOMETRY_VERSIONS,
} from '@/features/render-engine/versions/sharp/geometry-versions'
import {
  CLONE_VERSION,
  HEAL_VERSION,
} from '@/features/render-engine/versions/sampled-versions'
import {
  AREA_VERSION,
  CLEAR_VERSION,
  ERASER_VERSION,
  PAINT_VERSION,
  SMUDGE_VERSION,
} from '@/features/render-engine/versions/stroke-versions'
import {
  COLOUR_LAYER_KIND,
  DOCUMENT_LAYER_KIND,
  GRADIENT_LAYER_KIND,
  PIXEL_LAYER_KIND,
  INPUT_LAYER_KIND,
  WORKFLOW_LAYER_KIND,
} from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { SharpOp } from '@/lib/images/sharp/ops'

/** The kinds of layer drawn as a layer: from an image of their own, painted or not, or, for a fill layer, as an empty layer painted from its settings. */
export type PixelLayerKind =
  | typeof PIXEL_LAYER_KIND
  | typeof INPUT_LAYER_KIND
  | typeof GRADIENT_LAYER_KIND
  | typeof COLOUR_LAYER_KIND

/** The kinds of step drawn as a picture of their own, placed like a layer. */
export type PictureKind =
  | typeof PipelineStepKind.EmbeddedDocument
  | typeof DOCUMENT_LAYER_KIND
  | typeof WORKFLOW_LAYER_KIND

/**
 * Which steps the browser engines can draw, and how, by the kind of step and,
 * for a Sharp step, its operation. A step with no entry is drawn by the server
 * (decision 5 of the browser preview to-do). Entries are added here, never in
 * the engines, as each step passes its parity check in every engine.
 */
export interface BrowserVersions {
  sharp: Readonly<Partial<Record<SharpOp['op'], BrowserVersion>>>
  layers: Readonly<Partial<Record<PixelLayerKind, BrowserVersion>>>
  pictures: Readonly<Partial<Record<PictureKind, BrowserVersion>>>
  /** How each stroke tool is drawn on a painted layer (decision 24); a painted layer with a stroke whose tool has none is drawn by the server (decision 25). */
  strokes: Readonly<Partial<Record<StrokeTool, StrokeVersion>>>
  /** The stand-in of an AI tool that changes the size (decision 7). */
  aiStandIn: BrowserVersion | undefined
  /** A mask layer (decision 2 of the masks to-do). */
  maskLayer: BrowserVersion | undefined
  /** A LUT step (decision 6 of the LUT to-do). */
  lut: BrowserVersion | undefined
  /** A LUT's recipe, in floating point (LUT lab decision 11). */
  recipe: BrowserVersion | undefined
  /** A step drawn through its own mask (masks decisions 3 and 7). */
  stepMask: BrowserVersion | undefined
  /** Steps clipped to a base (masks decision 14). */
  clip: BrowserVersion | undefined
}

/** No step drawn in the browser. */
export const NO_BROWSER_VERSIONS: BrowserVersions = {
  sharp: {},
  layers: {},
  pictures: {},
  strokes: {},
  aiStandIn: undefined,
  maskLayer: undefined,
  lut: undefined,
  recipe: undefined,
  stepMask: undefined,
  clip: undefined,
}

/** The steps the browser draws: layers, painted layers with every stroke tool and pictures of their own (section 5), and Sharp steps and the stand-in of an AI tool that changes the size (section 6). */
export const BROWSER_VERSIONS: BrowserVersions = {
  sharp: {
    ...SHARP_GEOMETRY_VERSIONS,
    ...SHARP_COLOUR_VERSIONS,
    ...SHARP_FILTER_VERSIONS,
  },
  layers: {
    [PIXEL_LAYER_KIND]: PIXEL_LAYER_VERSION,
    [INPUT_LAYER_KIND]: PIXEL_LAYER_VERSION,
    [GRADIENT_LAYER_KIND]: PIXEL_LAYER_VERSION,
    [COLOUR_LAYER_KIND]: PIXEL_LAYER_VERSION,
  },
  pictures: {
    [PipelineStepKind.EmbeddedDocument]: PICTURE_VERSION,
    [DOCUMENT_LAYER_KIND]: PICTURE_VERSION,
    [WORKFLOW_LAYER_KIND]: PICTURE_VERSION,
  },
  strokes: {
    paint: PAINT_VERSION,
    eraser: ERASER_VERSION,
    smudge: SMUDGE_VERSION,
    clone: CLONE_VERSION,
    heal: HEAL_VERSION,
    fill: AREA_VERSION,
    gradient: AREA_VERSION,
    bucket: AREA_VERSION,
    clear: CLEAR_VERSION,
  },
  aiStandIn: AI_STAND_IN_VERSION,
  maskLayer: MASK_LAYER_VERSION,
  lut: LUT_VERSION,
  recipe: RECIPE_VERSION,
  stepMask: STEP_MASK_VERSION,
  clip: CLIP_VERSION,
}
