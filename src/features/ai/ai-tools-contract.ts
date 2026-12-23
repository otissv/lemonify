import { z } from 'zod'

import { aiToolOfferSchema } from '@/features/ai/ai-tools'
import { endpoint } from '@/features/api/endpoint'
import { fileAnswerSchema } from '@/features/api/file-body'

const TAGS = ['AI tools']

export const aiToolsContract = {
  list: endpoint({
    method: 'GET',
    path: '/ai-tools',
    tags: TAGS,
    summary: 'The AI tools the server can run, with the models of each',
    description:
      'catalogue is null for a tool that adds no step of its own, such as one that makes a mask.',
  }).output(z.array(aiToolOfferSchema)),
}

export const aiModelsContract = {
  file: endpoint(
    {
      method: 'GET',
      path: '/ai-models/{name}/{file}',
      inputStructure: 'detailed',
      tags: TAGS,
      summary: 'A file of an AI model that runs in a browser',
      description:
        'The first request for a model can take a while, since the server fetches and checks it then.',
    },
    ['not_found'],
  )
    .input(
      z.object({ params: z.object({ name: z.string(), file: z.string() }) }),
    )
    .output(fileAnswerSchema),
}
