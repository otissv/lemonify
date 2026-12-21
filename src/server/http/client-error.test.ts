import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  ConflictError,
  LimitError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../errors'
import {
  GENERIC_MESSAGE,
  INVALID_REQUEST,
  describeFailure,
  errorResponse,
} from './client-error'
import { MemoryLogger } from './logger'

describe('describeFailure', () => {
  it('uses the message and status of a deliberate error', () => {
    const logger = new MemoryLogger()
    const cases: Array<[Error, number]> = [
      [new ValidationError('Enter a name.'), 422],
      [new NotFoundError('That image does not exist.'), 404],
      [new ConflictError('It changed.'), 409],
      [new LimitError('Too many.'), 429],
      [new UnauthorizedError(), 401],
    ]
    for (const [error, status] of cases) {
      expect(describeFailure(error, logger)).toEqual({
        message: error.message,
        status,
      })
    }
  })

  it('hides every other error behind a general message and logs the detail', () => {
    const logger = new MemoryLogger()
    const failure = describeFailure(
      new Error('SQLITE_ERROR: no such table: secrets at /home/x/app.ts'),
      logger,
      { route: '/api/x' },
    )
    expect(failure).toEqual({ message: GENERIC_MESSAGE, status: 500 })
    expect(JSON.stringify(failure)).not.toContain('SQLITE')
    expect(logger.lines[0]?.level).toBe('error')
    expect(logger.lines[0]?.message).toContain('SQLITE_ERROR')
    expect(logger.lines[0]?.fields.route).toBe('/api/x')
  })
})

describe('describeFailure with a failed schema', () => {
  function zodFailure(schema: z.ZodType, input: unknown): z.ZodError {
    const parsed = schema.safeParse(input)
    if (parsed.success) throw new Error('expected the input to fail')
    return parsed.error
  }

  it('answers in general terms when Zod wrote the message, and logs its detail', () => {
    const logger = new MemoryLogger()
    const schema = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('sharp') }),
      z.object({ kind: z.literal('ai') }),
    ])
    const failure = describeFailure(zodFailure(schema, { kind: 'x' }), logger)
    expect(failure).toEqual({ message: INVALID_REQUEST, status: 422 })
    expect(logger.lines[0]?.level).toBe('warn')
    expect(logger.lines[0]?.fields.issues).toContain(
      'Invalid discriminator value',
    )
  })

  it('keeps a message the schema wrote for people', () => {
    const logger = new MemoryLogger()
    const failure = describeFailure(
      zodFailure(z.string().min(1, 'Enter a name.'), ''),
      logger,
    )
    expect(failure).toEqual({ message: 'Enter a name.', status: 422 })
  })
})

describe('errorResponse', () => {
  it('sends the project reply shape with the status', async () => {
    const response = errorResponse(
      new NotFoundError('Missing.'),
      new MemoryLogger(),
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ data: [], error: 'Missing.' })
  })
})
