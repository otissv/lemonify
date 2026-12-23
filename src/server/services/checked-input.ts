import type { z } from 'zod'

import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'
import { ValidationError } from '../errors.ts'

/** What a schema makes of input nobody has checked; refused in plain words, naming the value that is wrong. */
export function checkedInput<TSchema extends z.ZodType>(
  schema: TSchema,
  input: unknown,
  refusal: string,
): z.output<TSchema> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    throw new ValidationError(writtenIssueMessage(parsed.error, refusal), {
      cause: parsed.error,
    })
  }
  return parsed.data
}

/** The fields of a body nobody has checked; none when it is not an object, so what is missing is named. */
export function fieldsOf(input: unknown): Record<string, unknown> {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
    ? { ...input }
    : {}
}
