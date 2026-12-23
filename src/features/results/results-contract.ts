import { z } from 'zod'

import { describedInput, idParams } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { fileAnswerSchema } from '@/features/api/file-body'
import { pageSchema } from '@/features/lists/list-query'
import { resultListQuerySchema } from '@/features/results/result-requests'
import { resultUsageSchema, resultViewSchema } from '@/features/results/result'

const RESULTS = { inputStructure: 'detailed', tags: ['Results'] } as const

export const resultsContract = {
  list: endpoint(
    {
      ...RESULTS,
      method: 'GET',
      path: '/results',
      summary: 'A page of your results',
      description:
        'The images that took work to make or that you asked for: what AI steps made, exports and the images of runs. Of one kind, document or run, or of all. Sorted by newest or oldest.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(resultListQuerySchema) }))
    .output(pageSchema(resultViewSchema)),
  usage: endpoint({
    ...RESULTS,
    method: 'GET',
    path: '/results/usage',
    summary: 'How much space your results take, and how much they may',
  }).output(resultUsageSchema),
  file: endpoint(
    {
      ...RESULTS,
      method: 'GET',
      path: '/results/{id}/file',
      summary: 'The image of a result, to save',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(fileAnswerSchema),
  delete: endpoint(
    {
      ...RESULTS,
      method: 'DELETE',
      path: '/results/{id}',
      summary: 'Deletes a result',
      description:
        'An AI step whose result is deleted runs again when it is next needed.',
      successStatus: 204,
    },
    ['not_found'],
  ).input(z.object({ params: idParams })),
}
