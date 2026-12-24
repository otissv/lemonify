import type { DocumentView } from '@/features/documents/document'
import type { WorkflowView } from '@/features/workflows/workflow-view'

import type { CreateFromService } from '../services/create-from-service.ts'
import type { HandlerContext } from './handler-context.ts'

/** Makes a document from a workflow and a workflow from a document, for agents. */
export class AgentCopyHandler {
  readonly #createFrom: CreateFromService

  constructor(createFrom: CreateFromService) {
    this.#createFrom = createFrom
  }

  makeDocument({ actor, body }: HandlerContext): Promise<DocumentView> {
    return this.#createFrom.makeDocument(actor, body)
  }

  makeWorkflow({ actor, body }: HandlerContext): Promise<WorkflowView> {
    return this.#createFrom.makeWorkflow(actor, body)
  }
}
