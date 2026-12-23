import { z } from 'zod'

/**
 * What a request is, which decides how often it may be sent and how much work
 * it counts as: `queue` starts a render or an export, `ai` starts AI jobs,
 * `picture` reads part of a picture, and `default` is everything else.
 */
export const requestKindSchema = z.enum([
  'default',
  'queue',
  'ai',
  'picture',
  'upload',
])

export type RequestKind = z.infer<typeof requestKindSchema>
