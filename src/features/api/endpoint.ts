import { oc } from '@orpc/contract'
import type { ContractBuilder, OpenAPI, Route } from '@orpc/contract'
import { z } from 'zod'

import { ERROR_CODES } from '@/features/api/error-codes'
import type { ErrorCode } from '@/features/api/error-codes'
import { requestKindSchema } from '@/features/api/request-kind'
import type { RequestKind } from '@/features/api/request-kind'

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key'
export const REQUEST_ID_HEADER = 'X-Request-Id'
export const RATE_LIMIT_POLICY_HEADER = 'RateLimit-Policy'
export const RATE_LIMIT_HEADER = 'RateLimit'
export const RETRY_AFTER_HEADER = 'Retry-After'

/** How the OpenAPI document names each way to sign in. */
export const SESSION_SECURITY = 'session'
export const KEY_SECURITY = 'apiKey'

/** What an endpoint for someone who is signed in can answer with. */
export const SIGNED_IN_CODES = [
  'sign_in_required',
  'invalid_api_key',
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

/** What an endpoint that is not only for reading answers a read only key with. */
export const FULL_ACCESS_CODES = [
  'read_only_key',
] as const satisfies ReadonlyArray<ErrorCode>

/** What an endpoint for the person alone answers any key with. */
export const PERSON_CODES = [
  'person_only',
] as const satisfies ReadonlyArray<ErrorCode>

/** What an endpoint whose answer holds a secret can answer a second time. */
export const SECRET_CODES = [
  'answer_not_kept',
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
  /** Whether it changes nothing, so a read only API key may use it; a GET always is, and another method says so. */
  isRead?: boolean
  /** Whether only the signed-in person may use it, and no API key. */
  isPersonOnly?: boolean
  /** Whether its answer holds a secret, which is given once and never stored. */
  hasSecret?: boolean
}

/** What the server reads of an endpoint beside its address. */
export const endpointMetaSchema = z.object({
  kind: requestKindSchema,
  isPublic: z.boolean(),
  isImmutable: z.boolean(),
  isRead: z.boolean(),
  isPersonOnly: z.boolean(),
  hasSecret: z.boolean(),
})

export type EndpointMeta = z.infer<typeof endpointMetaSchema>

/** Whether a request with this method makes or starts something, so it takes an Idempotency-Key. */
export function isRepeatable(method: string | undefined): boolean {
  return method === 'POST'
}

/** The codes that come from who may use an endpoint. */
function accessCodesOf({
  isPublic,
  isPersonOnly,
  isRead,
}: EndpointMeta): ReadonlyArray<ErrorCode> {
  if (isPublic) return []
  if (isPersonOnly) return [...SIGNED_IN_CODES, ...PERSON_CODES]
  return isRead ? SIGNED_IN_CODES : [...SIGNED_IN_CODES, ...FULL_ACCESS_CODES]
}

function codesOf(
  method: EndpointRoute['method'],
  meta: EndpointMeta,
  own: ReadonlyArray<ErrorCode>,
): ErrorCode[] {
  return [
    ...SHARED_CODES,
    ...accessCodesOf(meta),
    ...(method === 'GET' ? [] : CHANGE_CODES),
    ...(isRepeatable(method) ? REPEAT_CODES : []),
    ...(meta.hasSecret ? SECRET_CODES : []),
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

/** Who may use an endpoint, as the document says it; everyone signed in, with a cookie or a key, when it says nothing. */
function securityOf({
  isPublic,
  isPersonOnly,
}: EndpointMeta): Pick<OpenAPI.OperationObject, 'security'> {
  if (isPublic) return { security: [] }
  return isPersonOnly ? { security: [{ [SESSION_SECURITY]: [] }] } : {}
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
    isRead = false,
    isPersonOnly = false,
    hasSecret = false,
    ...route
  }: EndpointRoute,
  codes: ReadonlyArray<ErrorCode> = [],
): Endpoint {
  const { method } = route
  const meta: EndpointMeta = {
    kind,
    isPublic,
    isImmutable,
    isRead: isRead || method === 'GET',
    isPersonOnly,
    hasSecret,
  }
  return oc
    .$meta<EndpointMeta>(meta)
    .route({
      ...route,
      spec: (operation) => ({
        ...withHeaders(operation, method),
        ...securityOf(meta),
      }),
    })
    .errors(errorsOf(codesOf(method, meta, codes))) as unknown as Endpoint
}
