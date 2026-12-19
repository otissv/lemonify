import { sha256Hex } from '@/lib/sha256'
import { isLayerStep } from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { LutInput } from '@/features/luts/lut-lookup'
import type { StepBlend } from '@/features/pipeline/step-blend'
import type { LayerSettings } from '@/features/pipeline/layer'
import type { AiStep, SharpStep } from '@/features/pipeline/pipeline'
import type { LayerStep } from '@/features/pipeline/layer-kinds'
import type { PlanScale } from '@/features/pipeline/plan/plan-steps'
import type { PortraitFocusSettings } from '@/features/portrait-focus/portrait-focus'

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (typeof value !== 'object' || value === null) return value
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(value).sort()) {
    sorted[key] = sortKeys(Reflect.get(value, key))
  }
  return sorted
}

/** An embedded document layer as the key sees it: what its picture starts from, the steps it applies as the key sees them, and where it is placed. */
export interface KeyedEmbeddedDocument extends LayerSettings {
  kind: typeof PipelineStepKind.EmbeddedDocument
  base: string
  steps: ReadonlyArray<KeyedStep>
}

/** A document layer or workflow layer as the key sees it: the picture of what it uses, as the key sees that, and where it is placed. Its steps follow the used item, so a change to the item is another key. */
export const USED_PICTURE = 'used-picture'

export interface KeyedUsedPicture extends LayerSettings {
  kind: typeof USED_PICTURE
  base: string
  steps: ReadonlyArray<KeyedStep>
}

/** A mask layer as the key sees it: its mask with images named by content and its painting by what is painted (`maskIdentity`). */
export interface KeyedMaskLayer {
  kind: typeof PipelineStepKind.MaskLayer
  mask: unknown
}

/** Steps shown through a mask as the key sees them: a step with its own mask, or a group's steps, and the mask with images named by content. */
export interface KeyedMasked {
  kind: 'masked'
  mask: unknown
  steps: ReadonlyArray<KeyedStep>
}

/** A base with steps clipped to it as the key sees it (masks decision 14). */
export interface KeyedClipped {
  kind: 'clipped'
  base: ReadonlyArray<KeyedStep>
  steps: ReadonlyArray<KeyedStep>
}

/** A Portrait focus step as the key sees it: its settings and its depth by content hash, or null before it is worked out. */
export interface KeyedPortraitFocus {
  kind: typeof PipelineStepKind.PortraitFocus
  settings: PortraitFocusSettings
  depth: string | null
}

/** A LUT step as the key sees it: its LUT by content hash, and how it is applied. */
export interface KeyedLut {
  kind: typeof PipelineStepKind.Lut
  lut: string
  input: LutInput
  blend: StepBlend | undefined
}

/** U²-Net's matte of the picture so far, as the key of the matte a Subject (AI) resize crops by sees it (AI tools decision 59). */
export interface KeyedSubjectMatte {
  kind: 'subject-matte'
  model: string
}

/** A Subject (AI) resize as the key sees it: its options and the model whose matte it crops by, which together with the steps before it say what it draws. */
export interface KeyedSubjectResize {
  kind: 'subject-resize'
  options: Readonly<Record<string, unknown>>
  model: string
}

/** A step as the key sees it. A layer's `sourceId` must already be the image's content hash, so the key means the same wherever the image is stored. */
export type KeyedStep =
  | SharpStep
  | LayerStep
  | AiStep
  | KeyedEmbeddedDocument
  | KeyedUsedPicture
  | KeyedMaskLayer
  | KeyedMasked
  | KeyedClipped
  | KeyedPortraitFocus
  | KeyedLut
  | KeyedSubjectMatte
  | KeyedSubjectResize
  | PlanScale

function stepIdentity(step: KeyedStep): unknown {
  if (
    step.kind === 'scale' ||
    step.kind === PipelineStepKind.MaskLayer ||
    step.kind === PipelineStepKind.PortraitFocus ||
    step.kind === PipelineStepKind.Lut ||
    step.kind === 'subject-matte' ||
    step.kind === 'subject-resize'
  )
    return step
  if (step.kind === 'masked')
    return {
      kind: step.kind,
      mask: step.mask,
      steps: step.steps.map(stepIdentity),
    }
  if (step.kind === 'clipped')
    return {
      kind: step.kind,
      base: step.base.map(stepIdentity),
      steps: step.steps.map(stepIdentity),
    }
  if (step.kind === USED_PICTURE) {
    return { ...step, steps: step.steps.map(stepIdentity) }
  }
  if (isLayerStep(step)) {
    const {
      id: _id,
      enabled: _enabled,
      name: _name,
      mask: _mask,
      ...identity
    } = step
    return identity
  }
  switch (step.kind) {
    case PipelineStepKind.Sharp:
      return {
        kind: step.kind,
        op: step.op,
        options: step.options,
        blend: step.blend,
      }
    case PipelineStepKind.Ai:
      return { kind: step.kind, tool: step.tool, settings: step.settings }
    case PipelineStepKind.EmbeddedDocument:
      return { ...step, steps: step.steps.map(stepIdentity) }
  }
}

/**
 * A hash of what a picture starts from (the canvas) and the steps applied to
 * it, in order. Equal keys mean equal pixels, so an image found under a key
 * can be reused. Step ids, whether a step is switched on, and the order
 * options were written in do not matter. SHA-256 by Web Crypto, which the
 * server and the browser both have, so a key made in one is found by the other.
 */
export async function renderKey(
  baseKey: string,
  steps: ReadonlyArray<KeyedStep>,
): Promise<string> {
  const identity = sortKeys({
    base: baseKey,
    steps: steps.map(stepIdentity),
  })
  return sha256Hex(JSON.stringify(identity))
}
