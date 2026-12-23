import type { DocumentSummary } from '@/features/documents/document'
import type { RunView } from '@/features/workflows/workflow-run'
import type { WorkflowView } from '@/features/workflows/workflow-view'

import type { ChosenImagesService } from '../services/chosen-images-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class ChosenImagesHandler {
  readonly #images: ChosenImagesService

  constructor(images: ChosenImagesService) {
    this.#images = images
  }

  documents({
    actor,
    body,
    signal,
  }: HandlerContext): Promise<DocumentSummary[]> {
    return this.#images.makeDocuments(actor, body, signal)
  }

  addToWorkflow({
    actor,
    params,
    body,
    signal,
  }: ItemContext): Promise<WorkflowView> {
    return this.#images.addToWorkflow(actor, params.id, body, signal)
  }

  run({ actor, params, body, signal }: ItemContext): Promise<RunView> {
    return this.#images.run(actor, params.id, body, signal)
  }
}
