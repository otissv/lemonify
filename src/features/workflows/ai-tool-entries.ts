import type { AiToolOffer } from '@/features/ai/ai-functions'
import type {
  AiCatalogue,
  AiToolId,
  AiToolSummary,
} from '@/features/ai/ai-tools'

/** An AI tool that adds a step, with the models it offers. */
export interface AiToolEntry {
  tool: AiToolSummary
  catalogue: AiCatalogue
}

/** The tools that add a step; a mask tool has no models to choose and is offered in the mask options instead. */
export function stepToolEntries(
  offers: ReadonlyArray<AiToolOffer>,
): AiToolEntry[] {
  const entries: AiToolEntry[] = []
  for (const { tool, catalogue } of offers) {
    if (catalogue !== null) entries.push({ tool, catalogue })
  }
  return entries
}

export function catalogueOf(
  entries: ReadonlyArray<AiToolEntry>,
  tool: AiToolId,
): AiCatalogue | undefined {
  return entries.find((entry) => entry.tool.id === tool)?.catalogue
}
