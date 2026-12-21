import {
  AiToolId,
  COLOURISE_STRENGTH,
  DEBLUR_BLUR_LABELS,
  DEBLUR_STRENGTH,
  LOW_LIGHT_STRENGTH,
  FACE_RESTORE_STRENGTH,
} from '@/features/ai/ai-tools'
import type { AiStepToolId } from '@/features/ai/ai-tools'
import type { AiCatalogue } from '@/features/ai/ai-tools'
import type { AiStarting } from '@/features/pipeline/step-reset'
import { createAiStep } from '@/features/pipeline/pipeline'
import type { AiStep } from '@/features/pipeline/pipeline'
import { defaultUpscaleSettings } from '@/features/upscale/upscale-settings'

/** The tool and the settings its catalogue starts a new step with, which a reset goes back to. */
export function startingAiContent(
  tool: AiStepToolId,
  catalogue: AiCatalogue,
): AiStarting {
  if (catalogue.tool !== tool)
    throw new RangeError(
      `That catalogue is ${catalogue.tool}'s, not ${tool}'s.`,
    )
  switch (catalogue.tool) {
    case AiToolId.Upscale:
      return {
        tool: catalogue.tool,
        settings: defaultUpscaleSettings(catalogue),
      }
    case AiToolId.Denoise:
      return {
        tool: catalogue.tool,
        settings: { model: catalogue.defaultModel },
      }
    case AiToolId.FaceRestore:
      return {
        tool: catalogue.tool,
        settings: {
          model: catalogue.defaultModel,
          strength: FACE_RESTORE_STRENGTH.start,
        },
      }
    case AiToolId.Colourise:
      return {
        tool: catalogue.tool,
        settings: {
          model: catalogue.defaultModel,
          strength: COLOURISE_STRENGTH.start,
        },
      }
    case AiToolId.Deblur:
      return {
        tool: catalogue.tool,
        settings: {
          blur: catalogue.defaultBlur,
          strength: DEBLUR_STRENGTH.start,
        },
      }
    case AiToolId.LowLight:
      return {
        tool: catalogue.tool,
        settings: {
          model: catalogue.defaultModel,
          strength: LOW_LIGHT_STRENGTH.start,
        },
      }
  }
}

/** A new step for an AI tool, with the settings that tool's catalogue starts from. */
export function createAiStepFor(
  tool: AiStepToolId,
  catalogue: AiCatalogue,
): AiStep {
  return createAiStep(startingAiContent(tool, catalogue))
}

/** A short line about an AI step's settings, shown under its name. */
export function aiStepSummary(step: AiStep): string {
  switch (step.tool) {
    case AiToolId.Upscale:
      return `${step.settings.model} · ${step.settings.scale}×`
    case AiToolId.Denoise:
      return step.settings.model
    case AiToolId.FaceRestore:
    case AiToolId.Colourise:
    case AiToolId.LowLight:
      return `${step.settings.model} · ${step.settings.strength}%`
    case AiToolId.Deblur:
      return `${DEBLUR_BLUR_LABELS[step.settings.blur]} blur · ${step.settings.strength}%`
  }
}

/** The catalogue the server gave for each AI tool it offers. */
export type AiCatalogues = ReadonlyArray<{
  tool: AiToolId
  catalogue: AiCatalogue
}>

export function catalogueFor(
  catalogues: AiCatalogues,
  tool: AiToolId,
): AiCatalogue | undefined {
  return catalogues.find((entry) => entry.tool === tool)?.catalogue
}
