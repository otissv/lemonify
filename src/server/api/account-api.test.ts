// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'

import { ApiHarness } from '../testing/api-harness.ts'
import { describeApi } from './openapi-document.ts'

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
  harness.users.add({
    id: 'ann',
    name: 'Ann',
    email: 'ann@example.com',
    createdAt: '2026-01-01T00:00:00.000Z',
  })
})

afterAll(() => {
  expect(harness.api.untried(apiContract.users, apiContract.auth)).toEqual([])
})

describe('who is signed in', () => {
  it('is the person whose session it is, with nothing else of the account', async () => {
    const response = await harness.send('GET', '/users/me')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      id: 'ann',
      name: 'Ann',
      email: 'ann@example.com',
    })
  })

  it('is refused for nobody, and for an account that is gone', async () => {
    for (const actor of [null, { userId: 'gone', name: 'Gone' }]) {
      harness.actor = actor
      const response = await harness.send('GET', '/users/me')
      expect(response.status).toBe(401)
      expect(await response.json()).toMatchObject({ code: 'sign_in_required' })
    }
  })
})

describe('what signing in needs', () => {
  it('is told to someone who is not signed in', async () => {
    harness.actor = null
    const response = await harness.send('GET', '/auth/options')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ emailEnabled: true })
  })

  it('is told to them with the description of the API, and nothing else is', async () => {
    const { paths } = await describeApi(apiContract)
    const answers: string[] = []
    const stranger = await ApiHarness.start(new Set())
    stranger.actor = null
    for (const [path, item] of Object.entries(paths ?? {})) {
      const address = path.replaceAll(/\{\w+\}/g, 'x')
      for (const method of Object.keys(item ?? {})) {
        const response = await stranger.send(method.toUpperCase(), address)
        if (response.status !== 401) answers.push(`${method} ${path}`)
      }
    }
    expect(answers.sort()).toEqual(['get /auth/options', 'get /openapi.json'])
  })
})
