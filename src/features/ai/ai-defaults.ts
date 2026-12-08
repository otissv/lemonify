import { AiToolId } from '@/features/ai/ai-tools'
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
  switch (tool) {
    case AiToolId.Upscale:
      return { tool, settings: defaultUpscaleSettings(catalogue) }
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
