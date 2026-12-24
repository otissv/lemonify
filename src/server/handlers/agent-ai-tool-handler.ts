import type { AiToolOffer } from '@/features/ai/ai-tools'

import type { AiToolService } from '../services/ai-tool-service.ts'

/** The AI tools and their models, for agents. */
export class AgentAiToolHandler {
  readonly #tools: AiToolService

  constructor(tools: AiToolService) {
    this.#tools = tools
  }

  list(): Promise<AiToolOffer[]> {
    return this.#tools.list()
  }
}
