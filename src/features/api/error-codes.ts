/**
 * Every code an error of the API can carry, with its status and what it means.
 * A code never changes its meaning, so an app can act on it; the message beside
 * it is for people and may be reworded.
 */
export const ERROR_CODES = {
  unreadable_request: {
    status: 400,
    meaning:
      'The request is not one the API can read, such as a body that is not JSON.',
  },
  invalid_idempotency_key: {
    status: 400,
    meaning:
      'The Idempotency-Key is empty, longer than 255 characters or not plain text.',
  },
  sign_in_required: { status: 401, meaning: 'Nobody is signed in.' },
  invalid_api_key: {
    status: 401,
    meaning: 'The API key was never made, or was cancelled.',
  },
  read_only_key: {
    status: 403,
    meaning: 'The API key may only read. Use one with full access.',
  },
  person_only: {
    status: 403,
    meaning:
      'No API key may do this. The person does it signed in on the website.',
  },
  cross_site_request: {
    status: 403,
    meaning: 'A page of another site sent a request that changes data.',
  },
  not_found: {
    status: 404,
    meaning: 'It does not exist, or it belongs to someone else.',
  },
  nothing_here: { status: 404, meaning: 'No endpoint has this address.' },
  method_not_allowed: {
    status: 405,
    meaning:
      'The address does not take this method; Allow lists those it takes.',
  },
  conflict: {
    status: 409,
    meaning: 'It cannot be done in the state things are in now.',
  },
  out_of_date: {
    status: 409,
    meaning:
      'It was changed since the revision the request names. Read it again, then make the change on that.',
  },
  selection_changed: {
    status: 409,
    meaning:
      'All of them were chosen, and they are not as many as count says. Read the list again, then choose.',
  },
  key_in_use: {
    status: 409,
    meaning: 'A key would belong to more than one action.',
  },
  document_in_use: {
    status: 409,
    meaning: 'A layer of another document or a workflow uses this document.',
  },
  workflow_in_use: {
    status: 409,
    meaning: 'A layer of a document or another workflow uses this workflow.',
  },
  run_in_progress: {
    status: 409,
    meaning: 'The run is still going. Cancel it first.',
  },
  name_in_use: {
    status: 409,
    meaning: 'Another one of yours has this name.',
  },
  request_in_progress: {
    status: 409,
    meaning: 'A request with this Idempotency-Key is still being worked on.',
  },
  outcome_unknown: {
    status: 409,
    meaning:
      'A request with this Idempotency-Key stopped part way. Look whether it was done before sending it with a new key.',
  },
  answer_not_kept: {
    status: 409,
    meaning:
      'A request with this Idempotency-Key was done, and its answer held a secret, so it is not kept. Undo what it made, then send it with a new key.',
  },
  job_failed: { status: 409, meaning: 'The job it waited for failed.' },
  invalid_input: {
    status: 422,
    meaning: 'A value is not valid; field names it when it is one value.',
  },
  invalid_cursor: {
    status: 422,
    meaning:
      'The cursor is not one this list gave for this search and sort. Start from the first page.',
  },
  unknown_action: {
    status: 422,
    meaning: 'There is no action with that id.',
  },
  nothing_to_undo: { status: 422, meaning: 'Every change is undone already.' },
  nothing_to_redo: { status: 422, meaning: 'No undone change is left.' },
  idempotency_key_reused: {
    status: 422,
    meaning: 'This Idempotency-Key was used for a different request.',
  },
  limit_reached: {
    status: 429,
    meaning: 'It would go past what one person may have or keep.',
  },
  rate_limited: {
    status: 429,
    meaning: 'Too many requests were sent. Wait, then send it again.',
  },
  internal_error: {
    status: 500,
    meaning: 'Something went wrong on the server.',
  },
  unavailable: {
    status: 503,
    meaning: 'Something the server needs cannot be reached. Try again later.',
  },
} as const satisfies Record<string, { status: number; meaning: string }>

export type ErrorCode = keyof typeof ERROR_CODES

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_CODES, value)
}
