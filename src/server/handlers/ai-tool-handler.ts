import type { AiToolOffer } from '@/features/ai/ai-tools'

import type { AiToolService } from '../services/ai-tool-service.ts'

export class AiToolHandler {
  readonly #aiTools: AiToolService

  constructor(aiTools: AiToolService) {
    this.#aiTools = aiTools
  }

  list(): Promise<AiToolOffer[]> {
    return this.#aiTools.list()
  }
}
