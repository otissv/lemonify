import { z } from 'zod'

import { describedOutput } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'

/** An OpenAPI document, as far as anything here reads it. */
export const apiDocumentSchema = z.looseObject({
  openapi: z.string(),
  info: z.looseObject({ title: z.string(), version: z.string() }),
  paths: z.record(z.string(), z.unknown()).optional(),
})

export type ApiDocument = z.infer<typeof apiDocumentSchema>

export const apiDocumentContract = {
  get: endpoint({
    method: 'GET',
    path: '/openapi.json',
    tags: ['About'],
    summary: 'This API as an OpenAPI document',
    description:
      'Every endpoint, what it takes and all it can answer, with a guide in info.description. Anyone can read this, signed in or not.',
    isPublic: true,
  }).output(describedOutput(apiDocumentSchema)),
}
