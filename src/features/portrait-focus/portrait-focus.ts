import { z } from 'zod'

import { StepMaskSchema } from '@/features/masks/mask'
import {
  stepClippedSchema,
  stepEnabledSchema,
  stepNameSchema,
} from '@/features/pipeline/step-common'

/** The kind of a Portrait focus step (AI tools decision 25). */
export const PORTRAIT_FOCUS_KIND = 'portrait-focus'

export const PORTRAIT_FOCUS_LABEL = 'Portrait focus'

/** How many pictures the blur is made at, from sharp to the strongest; each pixel blends the two its depth falls between (decision 26). */
export const PORTRAIT_FOCUS_LEVELS = 6

/** The strongest blur, at Blur strength 100, as a share of the picture's long side. */
const STRONGEST_SIGMA_SHARE = 0.02
const MAX_STRENGTH = 100

/**
 * What a Portrait focus step does with its depth (decision 27). Depths run
 * from 0, farthest, to 1, nearest, as Depth map gives them. `focus` is the
 * depth kept sharp, `depthOfField` the width of the sharp band around it,
 * and `strength` how strong the blur is farthest from it, 0 to 100.
 */
export const PortraitFocusSettingsSchema = z.strictObject({
  focus: z.number().min(0).max(1),
  strength: z.number().min(0).max(MAX_STRENGTH),
  depthOfField: z.number().min(0).max(1),
})
export type PortraitFocusSettings = z.output<typeof PortraitFocusSettingsSchema>

export const DEFAULT_PORTRAIT_FOCUS_SETTINGS: PortraitFocusSettings = {
  focus: 1,
  strength: 50,
  depthOfField: 0.15,
}

/** The render key of a picture: a SHA-256 in hex. */
const RenderKeySchema = z.string().regex(/^[0-9a-f]{64}$/)

/** The depth a step blurs by: a grey PNG worked out once with the Depth map model and kept with the document (decisions 25 and 40), named by its SHA-256, and the render key of the picture before the step it was worked out from (decision 30). */
export const PortraitDepthSchema = z.strictObject({
  digest: RenderKeySchema,
  from: RenderKeySchema,
})
export type PortraitDepth = z.output<typeof PortraitDepthSchema>

/** A Portrait focus step: its settings, and its depth once it has been worked out. */
export const PortraitFocusStepSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal(PORTRAIT_FOCUS_KIND),
  enabled: stepEnabledSchema,
  name: stepNameSchema,
  mask: StepMaskSchema.optional(),
  clipped: stepClippedSchema,
  settings: PortraitFocusSettingsSchema,
  depth: PortraitDepthSchema.optional(),
})
export type PortraitFocusStep = z.output<typeof PortraitFocusStepSchema>

/** A new Portrait focus step with these settings and no depth yet. */
export function createPortraitFocusStep(
  settings: PortraitFocusSettings = DEFAULT_PORTRAIT_FOCUS_SETTINGS,
): PortraitFocusStep {
  return {
    id: crypto.randomUUID(),
    kind: PORTRAIT_FOCUS_KIND,
    enabled: true,
    settings,
  }
}

/** What the step tells the person about its depth. */
export const DEPTH_OUT_OF_DATE = 'The depth is out of date'
export const DEPTH_NOT_WORKED_OUT = 'The depth has not been worked out yet'
export const DEPTH_GONE = 'The depth is no longer kept. Work it out again.'

function percent(share: number): string {
  return `${Math.round(share * 100)}%`
}

/** The line under a Portrait focus step's name: its focus, blur strength and depth of field. */
export function portraitFocusSummary(settings: PortraitFocusSettings): string {
  return `Focus ${percent(settings.focus)} · Blur ${Math.round(settings.strength)} · Depth of field ${percent(settings.depthOfField)}`
}

/** How blurred a pixel at `depth` (0 to 1) is, from 0, sharp, to 1, the strongest level: nothing inside the sharp band, then more the farther it is from the band, reaching 1 at the depth farthest from the focus. */
export function blurLevelOf(
  depth: number,
  settings: PortraitFocusSettings,
): number {
  const half = settings.depthOfField / 2
  const outside = Math.abs(depth - settings.focus) - half
  if (outside <= 0) return 0
  const farthest = Math.max(settings.focus, 1 - settings.focus) - half
  if (farthest <= 0) return 0
  return Math.min(1, outside / farthest)
}

/** The Gaussian sigma of each level, sharp first, for a picture with this long side. */
export function levelSigmas(longSide: number, strength: number): number[] {
  const strongest = (strength / MAX_STRENGTH) * STRONGEST_SIGMA_SHARE * longSide
  const sigmas: number[] = []
  for (let level = 0; level < PORTRAIT_FOCUS_LEVELS; level += 1) {
    sigmas.push((strongest * level) / (PORTRAIT_FOCUS_LEVELS - 1))
  }
  return sigmas
}

/**
 * The picture blurred by depth (decision 26): `levels` are the same RGBA
 * picture at each of `levelSigmas`, and `depth` one grey per pixel, 255
 * nearest. Each pixel blends the two levels its blur falls between.
 */
export function mixBlurLevels(
  levels: ReadonlyArray<Uint8Array>,
  depth: Uint8Array,
  settings: PortraitFocusSettings,
): Uint8Array {
  if (levels.length !== PORTRAIT_FOCUS_LEVELS)
    throw new RangeError(
      'Portrait focus needs one picture for each blur level.',
    )
  const pixels = depth.length
  for (const level of levels) {
    if (level.length !== pixels * 4)
      throw new RangeError('The depth is not the size of the picture.')
  }
  const byGrey = greyLevels(settings)
  const mixed = new Uint8Array(pixels * 4)
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const at = byGrey[depth[pixel] ?? 0] ?? 0
    const lower = Math.floor(at)
    const upper = Math.min(lower + 1, PORTRAIT_FOCUS_LEVELS - 1)
    const share = at - lower
    const from = levels[lower]
    const to = levels[upper]
    if (from === undefined || to === undefined)
      throw new RangeError('A blur level is missing.')
    for (let channel = pixel * 4; channel < pixel * 4 + 4; channel += 1) {
      const a = from[channel] ?? 0
      const b = to[channel] ?? 0
      mixed[channel] = Math.round(a + (b - a) * share)
    }
  }
  return mixed
}

/** For each grey of the depth, where it falls among the levels, from 0 to the last. */
function greyLevels(settings: PortraitFocusSettings): Float32Array {
  const levels = new Float32Array(256)
  for (let grey = 0; grey < 256; grey += 1) {
    levels[grey] =
      blurLevelOf(grey / 255, settings) * (PORTRAIT_FOCUS_LEVELS - 1)
  }
  return levels
}
