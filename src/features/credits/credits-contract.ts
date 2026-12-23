import { z } from 'zod'

import { endpoint } from '@/features/api/endpoint'
import { creditedModelSchema } from '@/lib/images/credited-model'

export const creditsContract = {
  list: endpoint({
    method: 'GET',
    path: '/credits',
    tags: ['About'],
    summary: 'The standard LUTs and models whose licence requires credit',
  }).output(z.array(creditedModelSchema)),
}
