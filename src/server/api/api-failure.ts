import { ORPCError } from '@orpc/server'

import { ERROR_CODES, isErrorCode } from '@/features/api/error-codes'
import type { ErrorCode } from '@/features/api/error-codes'
import type { Failure } from '@/features/api/failure'

import { fieldOfIssue, isAppError } from '../errors.ts'
import { INVALID_REQUEST, describeFailure } from '../http/client-error.ts'
import type { Logger } from '../http/logger.ts'
import { inRequest } from '../http/request-scope.ts'

const NOTHING_HERE = 'There is nothing at this address.'
const CROSS_SITE = 'That request came from another site, so it was refused.'
/** What oRPC calls a body it cannot read, or an input its schema refuses. */
const UNREADABLE = 'BAD_REQUEST'

type FailureDetail = { field?: string }

function detailOf(data: unknown): FailureDetail {
  if (typeof data !== 'object' || data === null || !('field' in data)) return {}
  return typeof data.field === 'string' ? { field: data.field } : {}
}

function failureBody(
  code: ErrorCode,
  error: string,
  detail: FailureDetail = {},
): Failure {
  return inRequest((requestId) => ({
    data: [],
    error,
    code,
    ...detail,
    requestId,
  }))
}

/** A refusal made before any endpoint runs. */
function refusal(
  code: ErrorCode,
  message: string,
  headers: HeadersInit = {},
): Response {
  return Response.json(failureBody(code, message), {
    status: ERROR_CODES[code].status,
    headers,
  })
}

/** A failure before oRPC has the request, answered as it would answer it. */
export function failed(error: ORPCError<string, FailureDetail>): Response {
  return Response.json(encodeFailure(error), { status: error.status })
}

export function nothingHere(): Response {
  return refusal('nothing_here', NOTHING_HERE)
}

export function wrongMethod(allowed: ReadonlyArray<string>): Response {
  return refusal('method_not_allowed', `Use ${allowed.join(' or ')} here.`, {
    Allow: allowed.join(', '),
  })
}

export function crossSiteRefused(): Response {
  return refusal('cross_site_request', CROSS_SITE)
}

function codeOf(error: unknown, status: number): ErrorCode {
  if (isAppError(error)) return error.code
  return status === ERROR_CODES.internal_error.status
    ? 'internal_error'
    : 'invalid_input'
}

/** Any failure of an endpoint, as the error oRPC sends: logged in full, answered with only what a caller may know. */
export function asApiError(
  error: unknown,
  logger: Logger,
  context: { method: string; path: string },
): ORPCError<string, FailureDetail> {
  if (error instanceof ORPCError && error.code === UNREADABLE) {
    logger.warn(INVALID_REQUEST, { ...context, detail: error.message })
    return new ORPCError('unreadable_request', {
      status: ERROR_CODES.unreadable_request.status,
      message: INVALID_REQUEST,
      data: {},
      cause: error,
    })
  }
  const { message, status } = describeFailure(error, logger, context)
  const code = codeOf(error, status)
  const field = isAppError(error) ? error.field : fieldOfIssue(error)
  return new ORPCError(code, {
    status: ERROR_CODES[code].status,
    message,
    data: field === undefined ? {} : { field },
    cause: error,
  })
}

/** The body oRPC sends for an error. One thrown outside an endpoint, such as for a body that is not JSON, has oRPC's own code. */
export function encodeFailure(error: ORPCError<string, unknown>): Failure {
  if (isErrorCode(error.code)) {
    return failureBody(error.code, error.message, detailOf(error.data))
  }
  return failureBody('unreadable_request', INVALID_REQUEST)
}
