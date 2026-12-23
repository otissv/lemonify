import { describe, expect, it } from 'vitest'

import { breakingChanges } from '@/features/api/breaking-changes'

type Parts = {
  sent?: object
  answered?: object
  parameters?: object[]
  required?: boolean
}

function document({
  sent = { type: 'object', properties: { name: { type: 'string' } } },
  answered = {
    type: 'object',
    properties: { id: { type: 'string' }, name: { type: 'string' } },
    required: ['id', 'name'],
  },
  parameters = [],
  required = false,
}: Parts = {}): object {
  return {
    paths: {
      '/things': {
        post: {
          parameters,
          requestBody: {
            required,
            content: { 'application/json': { schema: sent } },
          },
          responses: {
            200: { content: { 'application/json': { schema: answered } } },
          },
        },
      },
    },
  }
}

function changes(after: Parts, before: Parts = {}): string[] {
  return breakingChanges(document(before), document(after))
}

describe('breakingChanges', () => {
  it('finds nothing in the same document', () => {
    expect(changes({})).toEqual([])
  })

  it('lets endpoints, optional inputs and answer fields be added', () => {
    const more = {
      paths: {
        ...Object(document()).paths,
        '/others': { get: { responses: {} } },
      },
    }
    expect(breakingChanges(document(), more)).toEqual([])
    expect(
      changes({
        parameters: [{ name: 'q', in: 'query' }],
        sent: {
          type: 'object',
          properties: { name: { type: 'string' }, size: { type: 'number' } },
        },
        answered: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            size: { type: 'number' },
          },
          required: ['id', 'name', 'size'],
        },
      }),
    ).toEqual([])
  })

  it('finds an endpoint, a method or an answer that is gone', () => {
    expect(breakingChanges(document(), { paths: {} })).toEqual([
      'POST /things: is gone',
    ])
    expect(
      breakingChanges(document(), { paths: { '/things': { get: {} } } }),
    ).toEqual(['POST /things: is gone'])
    expect(
      breakingChanges(document(), { paths: { '/things': { post: {} } } }),
    ).toContain('POST /things: no longer answers 200')
  })

  it('finds an input that is now needed, gone or of another type', () => {
    expect(changes({ required: true })).toEqual([
      'POST /things: a body is now required',
    ])
    expect(
      changes({ parameters: [{ name: 'q', in: 'query', required: true }] }),
    ).toEqual(['POST /things: the query q parameter is now required'])
    expect(changes({}, { parameters: [{ name: 'q', in: 'query' }] })).toEqual([
      'POST /things: the query q parameter is gone',
    ])
    expect(
      changes({
        sent: {
          type: 'object',
          properties: { name: { type: 'number' } },
          required: ['name'],
        },
      }),
    ).toEqual([
      'POST /things body.name: the type changed',
      'POST /things body.name: is now required',
    ])
  })

  it('finds an answer field that is gone, sometimes missing or of another type', () => {
    expect(
      changes({
        answered: {
          type: 'object',
          properties: { id: { type: ['string', 'null'] } },
          required: ['id'],
        },
      }),
    ).toEqual([
      'POST /things 200.id: the type changed',
      'POST /things 200.name: is gone',
    ])
    expect(
      changes({
        answered: {
          type: 'object',
          properties: { id: { type: 'string' }, name: { type: 'string' } },
          required: ['id'],
        },
      }),
    ).toEqual(['POST /things 200.name: is no longer always there'])
  })

  it('lets a limit on what is sent be loosened, not tightened', () => {
    const upTo = (maxLength: number): Parts => ({
      sent: {
        type: 'object',
        properties: { name: { type: 'string', maxLength } },
      },
    })
    expect(changes(upTo(20), upTo(10))).toEqual([])
    expect(changes(upTo(5), upTo(10))).toEqual([
      'POST /things body.name: maxLength changed',
    ])
    expect(changes(upTo(5))).toEqual([
      'POST /things body.name: maxLength changed',
    ])
  })

  it('lets a choice be added to what is sent, and taken from what is answered', () => {
    const sent = (...choices: string[]): Parts => ({
      sent: { type: 'object', properties: { sort: { enum: choices } } },
    })
    const answered = (...choices: string[]): Parts => ({
      answered: { type: 'object', properties: { state: { enum: choices } } },
    })
    expect(changes(sent('a', 'b'), sent('a'))).toEqual([])
    expect(changes(sent('a'), sent('a', 'b'))).toHaveLength(1)
    expect(changes(answered('a'), answered('a', 'b'))).toEqual([])
    expect(changes(answered('a', 'b'), answered('a'))).toHaveLength(1)
  })

  it('lets error codes be added, as the API says apps must expect', () => {
    const coded = (...codes: string[]): Parts => ({
      answered: { type: 'object', properties: { code: { enum: codes } } },
    })
    expect(changes(coded('a', 'b'), coded('a'))).toEqual([])
  })

  it('looks inside lists and records', () => {
    const list = (type: string): Parts => ({
      answered: { type: 'array', items: { type } },
    })
    const record = (type: string): Parts => ({
      answered: { type: 'object', additionalProperties: { type } },
    })
    expect(changes(list('number'), list('string'))).toEqual([
      'POST /things 200[]: the type changed',
    ])
    expect(changes(record('number'), record('string'))).toEqual([
      'POST /things 200.*: the type changed',
    ])
  })

  it('follows the schemas the document shares, one that holds itself too', () => {
    const using = (title: string, shared = true): object => {
      const node = {
        type: 'object',
        properties: {
          title: { type: title },
          inside: {
            type: 'array',
            items: { $ref: '#/components/schemas/Node' },
          },
        },
      }
      return {
        ...document({
          answered: shared ? { $ref: '#/components/schemas/Node' } : node,
        }),
        components: { schemas: { Node: node } },
      }
    }
    expect(breakingChanges(using('string'), using('string'))).toEqual([])
    expect(breakingChanges(using('string', false), using('string'))).toEqual([])
    expect(breakingChanges(using('string'), using('number'))).toEqual([
      'POST /things 200.title: the type changed',
    ])
  })

  it('lets a new kind of thing be added, and compares each kind with itself', () => {
    const kinds = (...options: Array<[string, string]>) => ({
      oneOf: options.map(([kind, type]) => ({
        type: 'object',
        properties: { kind: { const: kind }, value: { type } },
        required: ['kind'],
      })),
    })
    const blur: [string, string] = ['blur', 'number']
    const text: [string, string] = ['text', 'string']
    for (const part of ['sent', 'answered'] as const) {
      expect(
        changes({ [part]: kinds(text, blur) }, { [part]: kinds(blur) }),
      ).toEqual([])
    }
    expect(changes({ sent: kinds(blur) }, { sent: kinds(blur, text) })).toEqual(
      ['POST /things body: the kind text is gone'],
    )
    expect(
      changes({ answered: kinds(blur) }, { answered: kinds(blur, text) }),
    ).toEqual([])
    expect(
      changes({ sent: kinds(['blur', 'string']) }, { sent: kinds(blur) }),
    ).toEqual(['POST /things body(blur).value: the type changed'])
  })

  it('compares the choices of a value one by one when there are as many', () => {
    const maybe = (...names: string[]): Parts => ({
      answered: {
        anyOf: [
          {
            type: 'object',
            properties: Object.fromEntries(
              names.map((name) => [name, { type: 'string' }]),
            ),
          },
          { type: 'null' },
        ],
      },
    })
    expect(changes(maybe('a', 'b'), maybe('a'))).toEqual([])
    expect(changes(maybe('a'), maybe('a', 'b'))).toEqual([
      'POST /things 200.b: is gone',
    ])
  })

  it('counts what it cannot judge as breaking', () => {
    const either = (...types: string[]): Parts => ({
      answered: { anyOf: types.map((type) => ({ type })) },
    })
    expect(changes(either('string', 'null'), either('string'))).toEqual([
      'POST /things 200: anyOf changed',
    ])
  })
})
