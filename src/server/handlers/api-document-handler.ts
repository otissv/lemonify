import type { ApiDocument } from '@/features/api-docs/api-document-contract'

import type { ApiDocumentService } from '../services/api-document-service.ts'

export class ApiDocumentHandler {
  readonly #documents: ApiDocumentService

  constructor(documents: ApiDocumentService) {
    this.#documents = documents
  }

  get(): Promise<ApiDocument> {
    return this.#documents.document()
  }
}
