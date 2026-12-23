import type { DocumentView } from '@/features/documents/document'
import type { EmbeddedDocumentStep } from '@/features/pipeline/pipeline'
import type { InputLayerCandidate } from '@/features/workflows/create-from-requests'
import type { WorkflowView } from '@/features/workflows/workflow-view'

import type { CreateFromService } from '../services/create-from-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class CreateFromHandler {
  readonly #createFrom: CreateFromService

  constructor(createFrom: CreateFromService) {
    this.#createFrom = createFrom
  }

  document({ actor, body }: HandlerContext): Promise<DocumentView> {
    return this.#createFrom.makeDocument(actor, body)
  }

  workflow({ actor, body }: HandlerContext): Promise<WorkflowView> {
    return this.#createFrom.makeWorkflow(actor, body)
  }

  inputLayers({
    actor,
    params,
    query,
  }: ItemContext): Promise<InputLayerCandidate[]> {
    return this.#createFrom.inputLayers(actor, params.id, query)
  }

  documentLayer({
    actor,
    params,
    body,
  }: ItemContext): Promise<EmbeddedDocumentStep> {
    return this.#createFrom.embedLayer(actor, params.id, body)
  }

  workflowLayer({
    actor,
    params,
    body,
  }: ItemContext): Promise<EmbeddedDocumentStep> {
    return this.#createFrom.embedWorkflow(actor, params.id, body)
  }
}
