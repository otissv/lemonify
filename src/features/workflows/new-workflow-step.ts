import { catalogueFor, createAiStepFor } from '@/features/ai/ai-defaults'
import type { AiCatalogues } from '@/features/ai/ai-defaults'
import {
  createColourLayerStep,
  createGradientLayerStep,
  createPixelLayerStep,
} from '@/features/pipeline/layer-kinds'
import {
  createGroupStep,
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { createLutStep } from '@/features/luts/lut-step'
import { REVEAL_ALL } from '@/features/masks/mask'
import { NO_PORTRAIT_FOCUS_IN_WORKFLOWS } from '@/features/pipeline/input-layer-rules'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { NO_CATALOGUE } from '@/features/tools/add-tool'
import type { ToolChoice } from '@/features/tools/tool-catalogue'
import { startingSharpOptions } from '@/features/pipeline/sharp-starting-options'
import { errorMessage } from '@/lib/error-message'

/** What a workflow can add: any tool a document has, a pixel layer, a mask layer, a gradient or colour layer, or a group. */
export type NewStepChoice =
  | ToolChoice
  | { kind: 'pixel-layer' }
  | { kind: 'mask-layer' }
  | { kind: 'gradient-layer' }
  | { kind: 'colour-layer' }
  | { kind: 'group' }

/** The new step for a choice, or why it cannot be made. */
export function newWorkflowStep(
  choice: NewStepChoice,
  catalogues: AiCatalogues,
): { step: PipelineStep } | { problem: string } {
  switch (choice.kind) {
    case 'pixel-layer':
      return { step: createPixelLayerStep() }
    case 'mask-layer':
      return { step: createMaskLayerStep(REVEAL_ALL) }
    case 'gradient-layer':
      return { step: createGradientLayerStep() }
    case 'colour-layer':
      return { step: createColourLayerStep() }
    case 'group':
      return { step: createGroupStep([]) }
    case 'sharp':
      return {
        step: createSharpStep(choice.value, startingSharpOptions(choice.value)),
      }
    case 'lut':
      return { step: createLutStep() }
    case 'portrait-focus':
      return { problem: NO_PORTRAIT_FOCUS_IN_WORKFLOWS }
    case 'ai': {
      const catalogue = catalogueFor(catalogues, choice.value)
      if (catalogue === undefined) return { problem: NO_CATALOGUE }
      try {
        return { step: createAiStepFor(choice.value, catalogue) }
      } catch (caught) {
        return { problem: errorMessage(caught, NO_CATALOGUE) }
      }
    }
  }
}
