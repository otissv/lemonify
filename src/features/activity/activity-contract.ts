import { z } from 'zod'

import {
  activityListQuerySchema,
  activitySchema,
} from '@/features/activity/activity'
import { describedInput, describedOutput } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { pageSchema } from '@/features/lists/list-query'

/** What was done with a person's account, which only they can see: a stolen key must not show its thief what was noticed. */
export const activityContract = {
  list: endpoint(
    {
      method: 'GET',
      path: '/activity',
      inputStructure: 'detailed',
      tags: ['Activity'],
      isPersonOnly: true,
      summary: 'A page of what was done with your account',
      description:
        'Sign-ins, API keys made and cancelled, agents approved and removed, webhooks made and removed, and deletions of several things at once: what, when and through what. Sorted by newest or oldest.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(activityListQuerySchema) }))
    .output(describedOutput(pageSchema(activitySchema))),
}
