import { z } from 'zod'

import { ERROR_CODES } from '@/features/api/error-codes'
import type { ErrorCode } from '@/features/api/error-codes'

const codes = Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]

/** What every refusal and failure of the API answers with. */
export const failureSchema = z.object({
  data: z.array(z.never()).max(0),
  /** What went wrong, in words for a person. */
  error: z.string(),
  code: z.enum(codes),
  /** The value that was wrong, as a path into the request such as `overrides.bindings`. */
  field: z.string().optional(),
  /** The id of the request, which the server's log lines carry too. */
  requestId: z.string(),
})

export type Failure = z.infer<typeof failureSchema>
