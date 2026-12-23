import { z } from 'zod'

import { endpoint } from '@/features/api/endpoint'

export const realtimeContract = {
  address: endpoint({
    method: 'GET',
    path: '/realtime',
    tags: ['Live updates'],
    summary: 'Where a connection for live updates is opened',
    description:
      'A WebSocket address. It says which of your documents, workflows, images and jobs changed, so they can be read again.',
  }).output(z.object({ url: z.string() })),
}
