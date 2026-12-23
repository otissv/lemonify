import { isAiStepTool } from '@/features/ai/ai-tools'
import type { AiCatalogue, AiToolId, AiToolOffer } from '@/features/ai/ai-tools'

import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'

export type AiToolList = Pick<AiToolRegistry, 'list' | 'catalogue'>

/** The AI tools a person can use, and the models of each. */
export class AiToolService {
  readonly #registry: AiToolList

  constructor(registry: AiToolList) {
    this.#registry = registry
  }

  /** Every tool with its models, in one answer (decision 3 of the server data to-do). */
  async list(): Promise<AiToolOffer[]> {
    const offers: AiToolOffer[] = []
    for (const tool of this.#registry.list()) {
      const catalogue = isAiStepTool(tool.id)
        ? await this.#registry.catalogue(tool.id)
        : null
      offers.push({ tool, catalogue })
    }
    return offers
  }

  /** The models one tool offers and which one a new step starts with. */
  catalogue(tool: AiToolId): Promise<AiCatalogue> {
    return this.#registry.catalogue(tool)
  }
}
