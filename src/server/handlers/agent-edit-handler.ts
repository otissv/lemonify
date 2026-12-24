import type {
  AgentEditsService,
  EditedItem,
} from '../services/agent-edits-service.ts'
import type { HandlerContext } from './handler-context.ts'

/** Edits of documents and workflows by agents. */
export class AgentEditHandler {
  readonly #edits: AgentEditsService

  constructor(edits: AgentEditsService) {
    this.#edits = edits
  }

  edit({ actor, body }: HandlerContext): Promise<EditedItem> {
    return this.#edits.edit(actor, body)
  }

  undo({ actor, body }: HandlerContext): Promise<EditedItem> {
    return this.#edits.undo(actor, body)
  }

  rename({
    actor,
    body,
  }: HandlerContext): Promise<{ id: string; name: string }> {
    return this.#edits.rename(actor, body)
  }
}
