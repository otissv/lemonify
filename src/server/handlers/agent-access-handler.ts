import type { AgentView } from '@/features/agents/agent'

import type { AgentAccessService } from '../services/agent-access-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class AgentAccessHandler {
  readonly #agents: AgentAccessService

  constructor(agents: AgentAccessService) {
    this.#agents = agents
  }

  list({ actor }: HandlerContext): Promise<AgentView[]> {
    return this.#agents.list(actor)
  }

  remove({ actor, params }: ItemContext): Promise<void> {
    return this.#agents.remove(actor, params.id)
  }
}
