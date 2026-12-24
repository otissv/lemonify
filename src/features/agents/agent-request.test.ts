import { describe, expect, it } from 'vitest'

import {
  isOpen,
  placeOf,
  readRequest,
  requestIn,
  returnsToOwnComputer,
  withRequestWhole,
} from '@/features/agents/agent-request'

const SITE = 'https://lemonify.example'
const SIGNED =
  'client_id=https%3A%2F%2Fagent.example%2Fclient.json&redirect_uri=https%3A%2F%2Fagent.example%2Fcallback&scope=read+write&state=12345678901234567890&ba_param=client_id&ba_param=scope&exp=2000000000&sig=a%2Bb%3D'

describe('withRequestWhole', () => {
  it.each(['/sign-in', '/approve-agent'])(
    'keeps the request to %s to the letter, under one name',
    (page) => {
      for (const site of ['', SITE]) {
        const address = withRequestWhole(`${site}${page}?${SIGNED}`, SITE)
        const url = new URL(address, SITE)
        expect(url.pathname).toBe(page)
        expect([...url.searchParams.keys()]).toEqual(['request'])
        expect(url.searchParams.get('request')).toBe(SIGNED)
      }
    },
  )

  it.each([
    '/agent-problem?error=invalid_client',
    '/sign-in',
    `https://agent.example/sign-in?${SIGNED}`,
    'https://agent.example/callback?code=abc',
    'cursor://callback?code=abc',
  ])('leaves %s as it is', (address) => {
    expect(withRequestWhole(address, SITE)).toBe(address)
  })
})

describe('an agent’s request', () => {
  it('is read from the address of a page', () => {
    expect(requestIn({ request: SIGNED })).toBe(SIGNED)
    expect(requestIn({})).toBeUndefined()
    expect(requestIn({ request: 3 })).toBeUndefined()
  })

  it('says who asks, for what, where the answer goes and until when', () => {
    expect(readRequest(SIGNED)).toEqual({
      address: new URL('https://agent.example/client.json'),
      returnsTo: new URL('https://agent.example/callback'),
      scopes: ['read', 'write'],
      expiresAt: new Date(2_000_000_000_000),
    })
    expect(readRequest('nonsense')).toBeNull()
  })

  it('can be answered until its time is over', () => {
    const request = readRequest(SIGNED)
    expect(isOpen(request, new Date(1_999_999_999_000))).toBe(true)
    expect(isOpen(request, new Date(2_000_000_000_000))).toBe(false)
    expect(isOpen(null)).toBe(false)
  })

  it.each([
    ['http://localhost:9000/callback', true, 'localhost:9000'],
    ['http://127.0.0.1:9000/callback', true, '127.0.0.1:9000'],
    ['http://[::1]:9000/callback', true, '[::1]:9000'],
    ['cursor:/callback', true, 'cursor:'],
    ['https://agent.example/callback', false, 'agent.example'],
  ])('goes back to %s', (address, isOwn, place) => {
    const url = new URL(address)
    expect(returnsToOwnComputer(url)).toBe(isOwn)
    expect(placeOf(url)).toBe(place)
  })
})
