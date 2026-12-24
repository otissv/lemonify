import type {
  DocumentSummary,
  DocumentView,
} from '@/features/documents/document'
import type { Page } from '@/features/lists/list-query'

import type { DocumentService } from '../services/document-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

/** Documents as agents ask for them. */
export class AgentDocumentHandler {
  readonly #documents: DocumentService

  constructor(documents: DocumentService) {
    this.#documents = documents
  }

  find({ actor, query }: HandlerContext): Promise<Page<DocumentSummary>> {
    return this.#documents.list(actor, query)
  }

  show({ actor, params }: ItemContext): Promise<DocumentView> {
    return this.#documents.get(actor, params.id)
  }

  create({ actor, body }: HandlerContext): Promise<DocumentView> {
    return this.#documents.make(actor, body)
  }
}
