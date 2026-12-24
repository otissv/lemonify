import type { LutPage } from '@/features/luts/lut.schema'

import type { LutService } from '../services/lut-service.ts'
import type { HandlerContext } from './handler-context.ts'

/** The person's own LUTs and the standard ones, for agents. */
export class AgentLutHandler {
  readonly #luts: LutService

  constructor(luts: LutService) {
    this.#luts = luts
  }

  own({ actor, query }: HandlerContext): Promise<LutPage> {
    return this.#luts.list(actor, query)
  }

  standard({ query }: HandlerContext): Promise<LutPage> {
    return this.#luts.standard(query)
  }
}
