import type { Page } from '@/features/lists/list-query'
import type { RunView } from '@/features/workflows/workflow-run'
import type {
  WorkflowSummary,
  WorkflowView,
} from '@/features/workflows/workflow-view'

import { StreamedFile } from '../http/streamed-file.ts'
import type { WorkflowService } from '../services/workflow-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class WorkflowHandler {
  readonly #workflows: WorkflowService

  constructor(workflows: WorkflowService) {
    this.#workflows = workflows
  }

  list({ actor, query }: HandlerContext): Promise<Page<WorkflowSummary>> {
    return this.#workflows.list(actor, query)
  }

  suggestName({ actor, query }: HandlerContext): Promise<{ name: string }> {
    return this.#workflows.suggestName(actor, query)
  }

  create({ actor, body }: HandlerContext): Promise<WorkflowView> {
    return this.#workflows.make(actor, body)
  }

  get({ actor, params }: ItemContext): Promise<WorkflowView> {
    return this.#workflows.get(actor, params.id)
  }

  update({ actor, params, body }: ItemContext): Promise<WorkflowSummary> {
    return this.#workflows.update(actor, params.id, body)
  }

  delete({ actor, params }: ItemContext): Promise<void> {
    return this.#workflows.delete(actor, params.id)
  }

  change({ actor, params, body }: ItemContext): Promise<WorkflowView> {
    return this.#workflows.edit(actor, params.id, body)
  }

  undo({ actor, params, body }: ItemContext): Promise<WorkflowView> {
    return this.#workflows.undoEdit(actor, params.id, body)
  }

  redo({ actor, params, body }: ItemContext): Promise<WorkflowView> {
    return this.#workflows.redoEdit(actor, params.id, body)
  }

  run({ actor, params, body }: ItemContext): Promise<RunView> {
    return this.#workflows.startRun(actor, params.id, body)
  }

  listRuns({ actor, query }: HandlerContext): Promise<Page<RunView>> {
    return this.#workflows.listRuns(actor, query)
  }

  getRun({ actor, params }: ItemContext): Promise<RunView> {
    return this.#workflows.getRun(actor, params.id)
  }

  cancelRun({ actor, params }: ItemContext): Promise<RunView> {
    return this.#workflows.cancelRun(actor, params.id)
  }

  deleteRun({ actor, params }: ItemContext): Promise<void> {
    return this.#workflows.deleteRun(actor, params.id)
  }

  async runFile({ actor, params }: ItemContext): Promise<StreamedFile> {
    const { stream, mediaType, bytes, fileName } =
      await this.#workflows.openRunArchive(actor, params.id)
    return new StreamedFile({
      stream,
      mediaType,
      bytes,
      downloadAs: fileName,
      immutable: false,
    })
  }
}
