import type { BrowserVersion } from '@/features/render-engine/browser-version'
import type {
  DOCUMENT_LAYER_KIND,
  IMAGE_LAYER_KIND,
  INPUT_LAYER_KIND,
  WORKFLOW_LAYER_KIND,
} from '@/features/pipeline/layer-kinds'
import type { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { SharpOp } from '@/lib/images/sharp/ops'

/** The kinds of layer drawn from an image of their own. */
export type ImageLayerKind = typeof IMAGE_LAYER_KIND | typeof INPUT_LAYER_KIND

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
  layers: Readonly<Partial<Record<ImageLayerKind, BrowserVersion>>>
  pictures: Readonly<Partial<Record<PictureKind, BrowserVersion>>>
  /** The stand-in of an AI tool that changes the size (decision 7). */
  aiStandIn: BrowserVersion | undefined
}

/** No step drawn in the browser. */
export const NO_BROWSER_VERSIONS: BrowserVersions = {
  sharp: {},
  layers: {},
  pictures: {},
  aiStandIn: undefined,
}

/** The steps the browser draws today: none yet; layers come with section 5 and Sharp operations with section 6. */
export const BROWSER_VERSIONS: BrowserVersions = {
  sharp: {},
  layers: {},
  pictures: {},
  aiStandIn: undefined,
}
