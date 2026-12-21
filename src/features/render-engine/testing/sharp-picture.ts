import type { LayerSettings } from '../../pipeline/layer.ts'
import type {
  PlanBase,
  PlanEngineStep,
} from '../../pipeline/plan/plan-steps.ts'

/** The pictures the parity check draws, the same ones the end-to-end documents are made from (e2e/fixtures.ts). */
export const SharpPicture = {
  Scene: 'scene',
  Cutout: 'cutout',
  /** Half see-through all over, smaller than the others. */
  Overlay: 'overlay',
  /** White, red and cyan at every alpha from none to whole, 256 × 96, only for the parity checks. */
  Fade: 'fade',
} as const

export type SharpPicture = (typeof SharpPicture)[keyof typeof SharpPicture]

/** Pixels Sharp made, as base64 RGBA rows, top first, alpha not premultiplied. */
export interface SharpPixels {
  width: number
  height: number
  raw: string
}

export interface SharpReference extends SharpPixels {
  /** The same picture as a lossless WebP, as the browser is sent it (decision 4). */
  webp: string
}

export interface SharpFill {
  width: number
  height: number
  rgba: readonly [number, number, number, number]
}

export interface SharpLayer {
  canvas: SharpPicture
  image: SharpPicture
  settings: LayerSettings
  /** The size to shrink the result to, as a server preview is; full size when absent. */
  preview?: { width: number; height: number }
}

/**
 * Steps the server's image engine draws, as a plan hands them over, with
 * every image named by the test picture it is: the command reads each name
 * as that picture's file.
 */
export interface SharpRender {
  input: PlanBase
  steps: ReadonlyArray<PlanEngineStep>
  /** The size to shrink the result to, as a server preview is; full size when absent. */
  preview?: { width: number; height: number }
}
