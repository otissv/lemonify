import { ZodError } from 'zod'

import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'
import { ERROR_REPORTING, ErrorKind, isAppError } from '../errors.ts'
import type { Logger } from './logger.ts'

export const GENERIC_MESSAGE = 'Something went wrong. Try again.'
export const INTERNAL_STATUS = 500
export const INVALID_REQUEST = 'That request is not valid.'

type LogContext = Record<string, string | number | boolean | null>

function describeIssues(error: ZodError): string {
  const parts: string[] = []
  for (const issue of error.issues) {
    const field = issue.path.map(String).join('.')
    parts.push(field === '' ? issue.message : `${field}: ${issue.message}`)
  }
  return parts.join('; ')
}

/** A failed schema keeps only a message written for people; Zod's own wording goes to the log. */
function describeInvalid(
  error: ZodError,
  logger: Logger,
  context: LogContext,
): { message: string; status: number } {
  const message = writtenIssueMessage(error, INVALID_REQUEST)
  logger.warn(message, {
    ...context,
    kind: ErrorKind.Validation,
    issues: describeIssues(error),
  })
  return { message, status: ERROR_REPORTING[ErrorKind.Validation].httpStatus }
}

/** The reply every API route sends when something fails, as the project's rules require. */
export type AppResponse<T> = { data: T[]; error: string }

/**
 * What a caller may be told about a failure. A deliberate error carries a
 * message written for people; anything else is logged with its detail and
 * answered in general terms, so no stack trace, path or SQL leaves the server.
 */
export function describeFailure(
  error: unknown,
  logger: Logger,
  context: LogContext = {},
): { message: string; status: number } {
  if (error instanceof ZodError) return describeInvalid(error, logger, context)
  if (isAppError(error)) {
    logger.warn(error.message, { ...context, kind: error.kind })
    return {
      message: error.message,
      status: ERROR_REPORTING[error.kind].httpStatus,
    }
  }
  logger.error(error instanceof Error ? error.message : String(error), {
    ...context,
    stack: error instanceof Error ? (error.stack ?? null) : null,
  })
  return { message: GENERIC_MESSAGE, status: INTERNAL_STATUS }
}

export function errorResponse(
  error: unknown,
  logger: Logger,
  context: Record<string, string | number | boolean | null> = {},
  headers: HeadersInit = {},
): Response {
  const { message, status } = describeFailure(error, logger, context)
  const body: AppResponse<never> = { data: [], error: message }
  return Response.json(body, { status, headers })
}
