import { apiDocumentSchema } from '@/features/api-docs/api-document-contract'
import type { ApiDocument } from '@/features/api-docs/api-document-contract'
import { apiContract } from '@/features/api/contract'

import { describeApi } from './openapi-document.ts'

/** The OpenAPI document of the whole API, as it is given to apps. */
export async function describeOwnApi(): Promise<ApiDocument> {
  return apiDocumentSchema.parse(await describeApi(apiContract))
}
