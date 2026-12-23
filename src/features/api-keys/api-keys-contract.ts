import { z } from 'zod'

import {
  apiKeySchema,
  madeApiKeySchema,
  newApiKeySchema,
} from '@/features/api-keys/api-key'
import { describedInput, idParams } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'

const KEYS = {
  inputStructure: 'detailed',
  tags: ['API keys'],
  isPersonOnly: true,
} as const

/** A person's keys, which only they can see or change: no key can, whatever its access. */
export const apiKeysContract = {
  list: endpoint({
    ...KEYS,
    method: 'GET',
    path: '/api-keys',
    summary: 'Your API keys, newest first, without the keys themselves',
  }).output(z.array(apiKeySchema)),
  create: endpoint(
    {
      ...KEYS,
      method: 'POST',
      path: '/api-keys',
      summary: 'Makes an API key',
      description:
        'The key is in token, this once: it is not kept, and cannot be read again. Sent again with the same Idempotency-Key it makes no second key, and answers answer_not_kept. A read only key can change nothing.',
      successStatus: 201,
      hasSecret: true,
    },
    ['invalid_input', 'limit_reached'],
  )
    .input(z.object({ body: describedInput(newApiKeySchema) }))
    .output(madeApiKeySchema),
  cancel: endpoint(
    {
      ...KEYS,
      method: 'DELETE',
      path: '/api-keys/{id}',
      summary: 'Cancels an API key, which stops working at once',
      successStatus: 204,
    },
    ['not_found'],
  ).input(z.object({ params: idParams })),
}
