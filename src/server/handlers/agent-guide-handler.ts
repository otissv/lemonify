import type {
  AgentGuideService,
  EditGuide,
} from '../services/agent-guide-service.ts'
import type { HandlerContext } from './handler-context.ts'

/** What an edit can be, for agents. */
export class AgentGuideHandler {
  readonly #guide: AgentGuideService

  constructor(guide: AgentGuideService) {
    this.#guide = guide
  }

  describe({ query }: Pick<HandlerContext, 'query'>): EditGuide {
    return this.#guide.describe(query)
  }
}
