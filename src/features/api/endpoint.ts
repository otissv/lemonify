import { oc } from '@orpc/contract'
import type { ContractBuilder, OpenAPI, Route } from '@orpc/contract'
import { z } from 'zod'

import { ERROR_CODES } from '@/features/api/error-codes'
import type { ErrorCode } from '@/features/api/error-codes'
import type { RequestKind } from '@/features/api/request-kind'

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key'
export const REQUEST_ID_HEADER = 'X-Request-Id'
export const RATE_LIMIT_POLICY_HEADER = 'RateLimit-Policy'
export const RATE_LIMIT_HEADER = 'RateLimit'
export const RETRY_AFTER_HEADER = 'Retry-After'

/** What an endpoint for someone who is signed in can answer with. */
export const SIGNED_IN_CODES = [
  'sign_in_required',
] as const satisfies ReadonlyArray<ErrorCode>

/** What any endpoint can answer with. */
export const SHARED_CODES = [
  'unreadable_request',
  'rate_limited',
  'internal_error',
  'unavailable',
] as const satisfies ReadonlyArray<ErrorCode>

/** What an endpoint that changes data can answer with. */
export const CHANGE_CODES = [
  'cross_site_request',
] as const satisfies ReadonlyArray<ErrorCode>

/** What an endpoint that makes or starts something can answer with. */
export const REPEAT_CODES = [
  'invalid_idempotency_key',
  'idempotency_key_reused',
  'request_in_progress',
  'outcome_unknown',
] as const satisfies ReadonlyArray<ErrorCode>

const errorDetailSchema = z.object({
  field: z.string().optional(),
  requestId: z.string(),
})

type EndpointErrors = Partial<
  Record<
    ErrorCode,
    { status: number; message: string; data: typeof errorDetailSchema }
  >
>

type Endpoint = ContractBuilder<
  z.ZodUnknown,
  z.ZodUnknown,
  EndpointErrors,
  EndpointMeta
>

export type EndpointRoute = Omit<Route, 'method' | 'path' | 'spec'> & {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: `/${string}`
  summary: string
  /** How it counts against the rate limits; `default` when left out. */
  kind?: RequestKind
  /** Whether it answers someone who is not signed in too. */
  isPublic?: boolean
  /** Whether what it answers never changes, so a browser may keep it. */
  isImmutable?: boolean
}

/** What the server reads of an endpoint beside its address. */
export type EndpointMeta = {
  kind: RequestKind
  isPublic: boolean
  isImmutable: boolean
}

/** Whether a request with this method makes or starts something, so it takes an Idempotency-Key. */
export function isRepeatable(method: string | undefined): boolean {
  return method === 'POST'
}

function codesOf(
  { method, isPublic }: { method: EndpointRoute['method']; isPublic: boolean },
  own: ReadonlyArray<ErrorCode>,
): ErrorCode[] {
  return [
    ...SHARED_CODES,
    ...(isPublic ? [] : SIGNED_IN_CODES),
    ...(method === 'GET' ? [] : CHANGE_CODES),
    ...(isRepeatable(method) ? REPEAT_CODES : []),
    ...own,
  ]
}

function errorsOf(codes: ReadonlyArray<ErrorCode>): EndpointErrors {
  const errors: EndpointErrors = {}
  for (const code of codes) {
    const { status, meaning } = ERROR_CODES[code]
    errors[code] = { status, message: meaning, data: errorDetailSchema }
  }
  return errors
}

const idempotencyParameter: OpenAPI.ParameterObject = {
  name: IDEMPOTENCY_KEY_HEADER,
  in: 'header',
  required: false,
  description:
    'A new value for each thing to be done, such as a UUID. The same request sent again with the same key within 24 hours gets the first answer, and nothing is done twice.',
  schema: { type: 'string', minLength: 1, maxLength: 255 },
}

const requestIdHeader: OpenAPI.HeaderObject = {
  description: 'The id of this request. Name it when you report a problem.',
  schema: { type: 'string' },
}

const limitHeaders: Record<string, OpenAPI.HeaderObject> = {
  [RATE_LIMIT_POLICY_HEADER]: {
    description:
      'Each limit that applies: q is how many it allows at once, and w how many seconds an empty one takes to fill again.',
    schema: { type: 'string' },
    example: '"default";q=300;w=60, "work";q=1200;w=60',
  },
  [RATE_LIMIT_HEADER]: {
    description:
      'What is left: r is how many more are allowed now, and t the seconds until the whole limit is there again. Left out while the limits cannot be read.',
    schema: { type: 'string' },
    example: '"default";r=299;t=1, "work";r=1199;t=1',
  },
}

const retryAfterHeader: OpenAPI.HeaderObject = {
  description: 'How many seconds to wait before trying again.',
  schema: { type: 'integer', minimum: 1 },
}

const NO_CONTENT_STATUS = '204'
const RATE_LIMITED_STATUS = String(ERROR_CODES.rate_limited.status)

function withHeaders(
  operation: OpenAPI.OperationObject,
  method: EndpointRoute['method'],
): OpenAPI.OperationObject {
  const responses: OpenAPI.ResponsesObject = {}
  for (const [status, response] of Object.entries(operation.responses ?? {})) {
    const { content, ...rest } = response as OpenAPI.ResponseObject
    responses[status] = {
      ...rest,
      ...(status === NO_CONTENT_STATUS || content === undefined
        ? {}
        : { content }),
      headers: {
        [REQUEST_ID_HEADER]: requestIdHeader,
        ...limitHeaders,
        ...(status === RATE_LIMITED_STATUS
          ? { [RETRY_AFTER_HEADER]: retryAfterHeader }
          : {}),
      },
    } as OpenAPI.ResponseObject
  }
  const parameters = isRepeatable(method)
    ? [...(operation.parameters ?? []), idempotencyParameter]
    : operation.parameters
  return {
    ...operation,
    ...(parameters === undefined ? {} : { parameters }),
    responses,
  }
}

/**
 * The start of an endpoint's contract: its address, and every error code it can
 * answer with, which the OpenAPI document lists. `codes` are the endpoint's
 * own; those every endpoint has are added.
 */
export function endpoint(
  {
    kind = 'default',
    isPublic = false,
    isImmutable = false,
    ...route
  }: EndpointRoute,
  codes: ReadonlyArray<ErrorCode> = [],
): Endpoint {
  return oc
    .$meta<EndpointMeta>({ kind, isPublic, isImmutable })
    .route({
      ...route,
      spec: (operation) => ({
        ...withHeaders(operation, route.method),
        ...(isPublic ? { security: [] } : {}),
      }),
    })
    .errors(
      errorsOf(codesOf({ method: route.method, isPublic }, codes)),
    ) as unknown as Endpoint
}
