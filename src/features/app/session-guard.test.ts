import { isRedirect } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'

import { guardSession, standsAlone } from '@/features/app/session-guard'

const ACTOR = { id: 'u1', name: 'Ann', email: 'ann@example.com' }

function redirectTarget(run: () => void): string | null {
  try {
    run()
  } catch (error) {
    if (isRedirect(error)) return String(error.options.to)
    throw error
  }
  return null
}

function guard(
  me: typeof ACTOR | null,
  pathname: string,
  search: Record<string, unknown> = {},
): void {
  guardSession(me, { pathname, search })
}

describe('guardSession', () => {
  it('sends a visitor who is not signed in to the sign-in page', () => {
    expect(redirectTarget(() => guard(null, '/documents/abc'))).toBe('/sign-in')
    expect(redirectTarget(() => guard(null, '/'))).toBe('/sign-in')
  })

  it('lets a visitor who is not signed in see the sign-in page', () => {
    expect(redirectTarget(() => guard(null, '/sign-in'))).toBeNull()
  })

  it('sends a signed-in User away from the sign-in page', () => {
    expect(redirectTarget(() => guard(ACTOR, '/sign-in'))).toBe('/')
  })

  it('lets a visitor who is not signed in open the link from a reset email', () => {
    expect(redirectTarget(() => guard(null, '/reset-password'))).toBeNull()
  })

  it('sends a signed-in User away from the reset page too', () => {
    expect(redirectTarget(() => guard(ACTOR, '/reset-password'))).toBe('/')
  })

  it('lets anyone read how to use the API', () => {
    for (const actor of [null, ACTOR]) {
      expect(redirectTarget(() => guard(actor, '/developers'))).toBeNull()
    }
  })

  it('takes an agent’s request along when the person has to sign in first', () => {
    const search = { request: 'client_id=a&sig=b' }
    try {
      guard(null, '/approve-agent', search)
      expect.unreachable()
    } catch (error) {
      if (!isRedirect(error)) throw error
      expect(error.options).toMatchObject({ to: '/sign-in', search })
    }
    expect(redirectTarget(() => guard(ACTOR, '/approve-agent', search))).toBe(
      null,
    )
  })

  it('lets an agent’s request ask a signed-in User to sign in again', () => {
    const search = { request: 'client_id=a&sig=b' }
    expect(redirectTarget(() => guard(ACTOR, '/sign-in', search))).toBeNull()
  })

  it('tells anyone what went wrong with an agent', () => {
    for (const actor of [null, ACTOR]) {
      expect(redirectTarget(() => guard(actor, '/agent-problem'))).toBeNull()
    }
  })

  it('lets a signed-in User see every other page', () => {
    expect(redirectTarget(() => guard(ACTOR, '/documents/abc'))).toBeNull()
  })
})

describe('standsAlone', () => {
  it('is true of the pages that are not part of the app', () => {
    for (const page of [
      '/sign-in',
      '/reset-password',
      '/developers',
      '/approve-agent',
      '/agent-problem',
    ]) {
      expect(standsAlone(page)).toBe(true)
    }
    expect(standsAlone('/')).toBe(false)
    expect(standsAlone('/library')).toBe(false)
  })
})
