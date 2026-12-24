import type { Page } from '@/features/lists/list-query'
import type { RunView } from '@/features/workflows/workflow-run'
import type {
  WorkflowSummary,
  WorkflowView,
} from '@/features/workflows/workflow-view'

import type { WorkflowService } from '../services/workflow-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

/** Workflows and their runs as agents ask for them. */
export class AgentWorkflowHandler {
  readonly #workflows: WorkflowService

  constructor(workflows: WorkflowService) {
    this.#workflows = workflows
  }

  find({ actor, query }: HandlerContext): Promise<Page<WorkflowSummary>> {
    return this.#workflows.list(actor, query)
  }

  show({ actor, params }: ItemContext): Promise<WorkflowView> {
    return this.#workflows.get(actor, params.id)
  }

  create({ actor, body }: HandlerContext): Promise<WorkflowView> {
    return this.#workflows.make(actor, body)
  }

  findRuns({ actor, query }: HandlerContext): Promise<Page<RunView>> {
    return this.#workflows.listRuns(actor, query)
  }
}
