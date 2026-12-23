import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  limitsText,
  schemaText,
  shapesIn,
} from '@/features/api-docs/schema-text'

function textOf(schema: z.ZodType): string {
  return schemaText(z.toJSONSchema(schema))
}

describe('schemaText', () => {
  it('writes an object a line for each field, with what it is held to', () => {
    expect(
      textOf(
        z.object({
          name: z.string().min(1).max(100),
          access: z.enum(['read', 'full']),
          usedAt: z.iso.datetime().nullable(),
          size: z.object({ width: z.number() }).optional(),
        }),
      ),
    ).toBe(`{
  name: string  // 1 to 100 characters
  access: "read" | "full"
  usedAt: string | null
  size?: {
    width: number
  }
}`)
  })

  it('writes lists, records and values that are always the same', () => {
    expect(textOf(z.array(z.string()))).toBe('string[]')
    expect(textOf(z.array(z.union([z.string(), z.number()])))).toBe(
      '(string | number)[]',
    )
    expect(textOf(z.tuple([z.number(), z.number()]))).toBe('[number, number]')
    expect(textOf(z.record(z.string(), z.number()))).toBe(
      '{\n  [name]: number\n}',
    )
    expect(textOf(z.literal('blur'))).toBe('"blur"')
  })

  it('names a shared shape, and says a file is one', () => {
    const ref = { $ref: '#/components/schemas/Image' }
    expect(schemaText({ type: 'array', items: ref })).toBe('Image[]')
    expect(
      schemaText({
        type: 'string',
        contentMediaType: 'application/octet-stream',
      }),
    ).toBe('file')
  })

  it('takes a schema that says nothing as anything', () => {
    for (const schema of [{}, undefined, true, { type: 7 }]) {
      expect(schemaText(schema)).toBe('anything')
    }
  })
})

describe('limitsText', () => {
  it('says the range, the default, and nothing for a limit that is none', () => {
    expect(
      limitsText({ type: 'integer', minimum: 1, maximum: 100, default: 50 }),
    ).toBe('1 to 100, 50 when left out')
    expect(limitsText(z.toJSONSchema(z.number().int()))).toBe('')
    expect(limitsText({ type: 'integer', minimum: 0 })).toBe('at least 0')
    expect(limitsText({ type: 'array', maxItems: 4 })).toBe('at most 4 items')
  })
})

describe('shapesIn', () => {
  it('finds each shape named anywhere in a schema once', () => {
    const image = { $ref: '#/components/schemas/Image' }
    expect(
      shapesIn({
        properties: {
          a: image,
          b: { items: image },
          c: { $ref: '#/components/schemas/Canvas' },
        },
      }),
    ).toEqual(['Canvas', 'Image'])
  })
})
