import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { writtenIssueMessage } from './zod-issue-message.ts'

const FALLBACK = 'That request is not valid.'

function failureOf(schema: z.ZodType, input: unknown): z.ZodError {
  const parsed = schema.safeParse(input)
  if (parsed.success) throw new Error('expected the input to fail')
  return parsed.error
}

describe('writtenIssueMessage', () => {
  it('keeps a message the schema wrote for people', () => {
    const error = failureOf(z.string().min(1, 'Enter a name.'), '')
    expect(writtenIssueMessage(error, FALLBACK)).toBe('Enter a name.')
  })

  it('replaces the message Zod wrote for a discriminated union', () => {
    const schema = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('sharp') }),
      z.object({ kind: z.literal('ai') }),
    ])
    expect(
      writtenIssueMessage(failureOf(schema, { kind: 'other' }), FALLBACK),
    ).toBe(FALLBACK)
  })

  it('replaces the message Zod wrote for a wrong type', () => {
    const schema = z.object({ name: z.string() })
    expect(writtenIssueMessage(failureOf(schema, { name: 4 }), FALLBACK)).toBe(
      FALLBACK,
    )
  })

  it('replaces the messages Zod wrote for sizes, values and keys', () => {
    expect(writtenIssueMessage(failureOf(z.number().max(1), 3), FALLBACK)).toBe(
      FALLBACK,
    )
    expect(
      writtenIssueMessage(failureOf(z.enum(['a', 'b']), 'c'), FALLBACK),
    ).toBe(FALLBACK)
    expect(
      writtenIssueMessage(
        failureOf(z.strictObject({}), { extra: 1 }),
        FALLBACK,
      ),
    ).toBe(FALLBACK)
    expect(
      writtenIssueMessage(failureOf(z.string().uuid(), 'x'), FALLBACK),
    ).toBe(FALLBACK)
  })

  it('keeps a message written in a refinement', () => {
    const schema = z
      .number()
      .refine((value) => value > 0, 'Use a number above zero.')
    expect(writtenIssueMessage(failureOf(schema, -1), FALLBACK)).toBe(
      'Use a number above zero.',
    )
  })

  it('uses the first written message when Zod wrote the first one', () => {
    const schema = z.object({
      kind: z.literal('a'),
      name: z.string().min(1, 'Enter a name.'),
    })
    expect(
      writtenIssueMessage(failureOf(schema, { kind: 'b', name: '' }), FALLBACK),
    ).toBe('Enter a name.')
  })
})
