import { StepMaskSchema } from '@/features/masks/mask'
import { z } from 'zod'

import {
  DEFAULT_LAYER_SETTINGS,
  layerSettingsSchema,
} from '@/features/pipeline/layer'
import type { LayerKindDefinition } from '@/features/pipeline/layer-kind-types'
import {
  stepClippedSchema,
  stepEnabledSchema,
  stepNameSchema,
} from '@/features/pipeline/step-common'

/**
 * The kind of layer each input image of a workflow goes in. A workflow has
 * exactly one; a document has none. It holds no image of its own and is
 * always on, so a workflow always has a place for its input
 * (`input-layer-rules.ts`).
 */
export const INPUT_LAYER_KIND = 'input-layer'

export const inputLayerStepSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal(INPUT_LAYER_KIND),
  /** Always on in a workflow (`WorkflowPipelineSchema`); typed as any step's switch so the shared step tools apply to it. */
  enabled: stepEnabledSchema,
  name: stepNameSchema,
  mask: StepMaskSchema.optional(),
  clipped: stepClippedSchema,
  ...layerSettingsSchema.shape,
})

export type InputLayerStep = z.output<typeof inputLayerStepSchema>

const EACH_INPUT_IMAGE = 'Each input image goes here'

export function createInputLayerStep(): InputLayerStep {
  return {
    id: crypto.randomUUID(),
    kind: INPUT_LAYER_KIND,
    enabled: true,
    ...DEFAULT_LAYER_SETTINGS,
  }
}

/**
 * The input layer draws nothing by itself: a workflow's pictures and runs put
 * an input image in it first (`fillInputLayer`), which makes it a pixel layer.
 */
export const inputLayerKind: LayerKindDefinition<InputLayerStep> = {
  title: 'Input layer',
  tools: [],
  sourceIds: () => [],
  withSourceIds: (step) => step,
  uses: () => undefined,
  withUsedIds: (step) => step,
  problem: () => undefined,
  display: () => ({ text: EACH_INPUT_IMAGE, problem: false }),
  plan: async () => ({ state: 'empty' }),
}
