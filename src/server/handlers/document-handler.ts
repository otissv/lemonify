import type {
  DocumentSummary,
  DocumentView,
} from '@/features/documents/document'
import type { Page } from '@/features/lists/list-query'

import type { DocumentService } from '../services/document-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class DocumentHandler {
  readonly #documents: DocumentService

  constructor(documents: DocumentService) {
    this.#documents = documents
  }

  list({ actor, query }: HandlerContext): Promise<Page<DocumentSummary>> {
    return this.#documents.list(actor, query)
  }

  create({ actor, body }: HandlerContext): Promise<DocumentView> {
    return this.#documents.make(actor, body)
  }

  get({ actor, params }: ItemContext): Promise<DocumentView> {
    return this.#documents.get(actor, params.id)
  }

  update({ actor, params, body }: ItemContext): Promise<DocumentSummary> {
    return this.#documents.update(actor, params.id, body)
  }

  delete({ actor, params }: ItemContext): Promise<void> {
    return this.#documents.delete(actor, params.id)
  }

  change({ actor, params, body }: ItemContext): Promise<DocumentView> {
    return this.#documents.edit(actor, params.id, body)
  }

  undo({ actor, params, body }: ItemContext): Promise<DocumentView> {
    return this.#documents.undoEdit(actor, params.id, body)
  }

  redo({ actor, params, body }: ItemContext): Promise<DocumentView> {
    return this.#documents.redoEdit(actor, params.id, body)
  }
}
