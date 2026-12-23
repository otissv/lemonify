// @vitest-environment node
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { apiDocumentSchema } from '@/features/api-docs/api-document-contract'
import { Audience, apiReference } from '@/features/api-docs/api-reference'
import type { ShownEndpoint } from '@/features/api-docs/api-reference'

const document = apiDocumentSchema.parse(
  JSON.parse(readFileSync('docs/api/openapi.v1.json', 'utf8')),
)
const { groups, shapes } = apiReference(document)
const endpoints = groups.flatMap((group) => group.endpoints)

function named(id: string): ShownEndpoint | undefined {
  return endpoints.find((endpoint) => endpoint.id === id)
}

describe('apiReference', () => {
  it('has every endpoint of the API once, by subject', () => {
    let count = 0
    for (const item of Object.values(document.paths ?? {})) {
      count += Object.keys(Object(item)).length
    }
    expect(endpoints).toHaveLength(count)
    expect(new Set(endpoints.map(({ id }) => id)).size).toBe(count)
    expect(groups.map(({ tag }) => tag)).toContain('Documents')
  })

  it('says who may use each', () => {
    expect(named('auth.options')?.audience).toBe(Audience.Anyone)
    expect(named('documents.list')?.audience).toBe(Audience.AnyKey)
    expect(named('renders.preview')?.audience).toBe(Audience.AnyKey)
    expect(named('documents.update')?.audience).toBe(Audience.FullKey)
    expect(named('apiKeys.list')?.audience).toBe(Audience.PersonOnly)
  })

  it('says what is sent, what is answered and every code of a refusal', () => {
    const create = named('apiKeys.create')
    expect(create).toMatchObject({ method: 'POST', path: '/api-keys' })
    expect(create?.body?.text).toContain('access: "read" | "full"')
    expect(create?.answers).toEqual([
      { status: '201', shape: expect.objectContaining({ shapes: [] }) },
    ])
    expect(create?.errors).toContainEqual({
      status: '403',
      codes: expect.arrayContaining(['person_only', 'cross_site_request']),
    })
    expect(named('images.list')?.inputs).toContainEqual({
      name: 'limit',
      place: 'query',
      required: false,
      type: 'integer',
      note: '1 to 100, 50 when left out',
    })
    expect(named('apiKeys.cancel')?.answers).toEqual([
      { status: '204', shape: undefined },
    ])
  })

  it('has every shape that is named', () => {
    const known = new Set(shapes.map(({ name }) => name))
    const used = endpoints.flatMap(({ body, answers }) => [
      ...(body?.shapes ?? []),
      ...answers.flatMap(({ shape }) => shape?.shapes ?? []),
    ])
    expect(used).toContain('DocumentChange')
    for (const name of [...used, ...shapes.flatMap((each) => each.shapes)]) {
      expect(known).toContain(name)
    }
  })
})
