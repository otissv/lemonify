import type { ApiDocument } from '@/features/api-docs/api-document-contract'

/** The OpenAPI document of the API, which stays the same while the server runs, so it is worked out once. */
export class ApiDocumentService {
  readonly #describe: () => Promise<ApiDocument>
  #described: Promise<ApiDocument> | undefined

  constructor(describe: () => Promise<ApiDocument>) {
    this.#describe = describe
  }

  document(): Promise<ApiDocument> {
    if (this.#described !== undefined) return this.#described
    const described = this.#describe()
    this.#described = described
    described.catch(() => {
      this.#described = undefined
    })
    return described
  }
}
