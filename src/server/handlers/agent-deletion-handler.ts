import type {
  AgentDeletionsService,
  DeletionReport,
  NamedDeletion,
} from '../services/agent-deletions-service.ts'
import type { HandlerContext } from './handler-context.ts'

/** What agents delete, once the person has agreed. */
export class AgentDeletionHandler {
  readonly #deletions: AgentDeletionsService

  constructor(deletions: AgentDeletionsService) {
    this.#deletions = deletions
  }

  named({ actor, body }: HandlerContext): Promise<NamedDeletion> {
    return this.#deletions.named(actor, body)
  }

  delete({ actor, body }: HandlerContext): Promise<DeletionReport> {
    return this.#deletions.delete(actor, body)
  }
}
