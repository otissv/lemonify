import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { ERROR_CODES } from '@/features/api/error-codes'

import {
  type AppError,
  ConflictError,
  ERROR_REPORTING,
  ErrorKind,
  JobFailedError,
  LimitError,
  NotFoundError,
  UnauthorizedError,
  UnavailableError,
  ValidationError,
  isAppError,
} from './errors'

describe('errors', () => {
  it('reports each kind with the status and exit code from the plan', () => {
    expect(ERROR_REPORTING[ErrorKind.Validation]).toEqual({
      httpStatus: 422,
      exitCode: 2,
    })
    expect(ERROR_REPORTING[ErrorKind.NotFound]).toEqual({
      httpStatus: 404,
      exitCode: 3,
    })
    expect(ERROR_REPORTING[ErrorKind.Conflict]).toEqual({
      httpStatus: 409,
      exitCode: 4,
    })
    expect(ERROR_REPORTING[ErrorKind.Limit]).toEqual({
      httpStatus: 429,
      exitCode: 5,
    })
    expect(ERROR_REPORTING[ErrorKind.Unauthorized].httpStatus).toBe(401)
    expect(ERROR_REPORTING[ErrorKind.JobFailed].exitCode).toBe(6)
  })

  it('keeps the class name, kind and message', () => {
    const cases: Array<[AppError, string]> = [
      [new ValidationError('bad'), ErrorKind.Validation],
      [new NotFoundError('missing'), ErrorKind.NotFound],
      [new ConflictError('stale'), ErrorKind.Conflict],
      [new LimitError('too many'), ErrorKind.Limit],
      [new UnauthorizedError(), ErrorKind.Unauthorized],
      [new JobFailedError('failed'), ErrorKind.JobFailed],
    ]
    for (const [error, kind] of cases) {
      expect(error.kind).toBe(kind)
      expect(error.name).toBe(error.constructor.name)
      expect(error).toBeInstanceOf(Error)
      expect(isAppError(error)).toBe(true)
    }
  })

  it('carries a fixed code: its own, or the one of its kind', () => {
    expect(new NotFoundError('missing').code).toBe('not_found')
    expect(new ConflictError('stale', { code: 'out_of_date' }).code).toBe(
      'out_of_date',
    )
  })

  it('gives each kind a default code with the status the kind is reported with', () => {
    for (const error of [
      new ValidationError('x'),
      new NotFoundError('x'),
      new ConflictError('x'),
      new LimitError('x'),
      new UnauthorizedError(),
      new UnavailableError('x'),
    ]) {
      expect(ERROR_CODES[error.code].status).toBe(
        ERROR_REPORTING[error.kind].httpStatus,
      )
    }
  })

  it('names the value that was wrong: the one it was given, or the first its schema refused', () => {
    const parsed = z
      .object({ size: z.object({ width: z.number() }) })
      .safeParse({ size: { width: 'x' } })
    expect(new ValidationError('x', { cause: parsed.error }).field).toBe(
      'size.width',
    )
    expect(new ValidationError('x', { field: 'name' }).field).toBe('name')
    expect(new ValidationError('x').field).toBeUndefined()
  })

  it('does not treat other errors as app errors', () => {
    expect(isAppError(new Error('x'))).toBe(false)
    expect(isAppError('x')).toBe(false)
    expect(
      isAppError(Object.assign(new Error('x'), { kind: ErrorKind.Validation })),
    ).toBe(false)
  })

  it('knows an app error raised by another copy of this module, as the dev server makes after a reload while the app it keeps lives on', async () => {
    vi.resetModules()
    const other = await import('./errors')

    const raised = new other.ValidationError('Sample at least one colour.')

    expect(other.ValidationError).not.toBe(ValidationError)
    expect(isAppError(raised)).toBe(true)
  })
})
