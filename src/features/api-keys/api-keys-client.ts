import type {
  ApiKeyView,
  MadeApiKey,
  NewApiKey,
} from '@/features/api-keys/api-key'
import { appApi } from '@/features/api/app-api'

/** The website's calls to the API keys of the API. */

export function listApiKeys(signal?: AbortSignal): Promise<ApiKeyView[]> {
  return appApi.apiKeys.list(undefined, { signal })
}

export function createApiKey(body: NewApiKey): Promise<MadeApiKey> {
  return appApi.apiKeys.create({ body })
}

export async function cancelApiKey(id: string): Promise<void> {
  await appApi.apiKeys.cancel({ params: { id } })
}
