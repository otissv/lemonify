import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getSessionFn } from '@/features/auth/session-functions'
import { forgetPerson, signedInActor } from '@/features/auth/session-query'

vi.mock('@/features/auth/session-functions', () => ({ getSessionFn: vi.fn() }))

const ANN = { userId: 'ann', name: 'Ann' }
let client: QueryClient

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getSessionFn).mockResolvedValue(ANN)
  client = new QueryClient()
})

describe('who is signed in', () => {
  it('is asked once for each page visited, not again while the page stays', async () => {
    await signedInActor(client, { pathname: '/', preload: false })
    await signedInActor(client, { pathname: '/', preload: false })
    expect(getSessionFn).toHaveBeenCalledTimes(1)
    await signedInActor(client, { pathname: '/library', preload: false })
    expect(getSessionFn).toHaveBeenCalledTimes(2)
  })

  it('is not asked when a link is only pointed at', async () => {
    await signedInActor(client, { pathname: '/', preload: false })
    const actor = await signedInActor(client, {
      pathname: '/library',
      preload: true,
    })
    expect(actor).toEqual(ANN)
    expect(getSessionFn).toHaveBeenCalledTimes(1)
  })

  it('is asked again once someone signed in or out, with nothing kept of before', async () => {
    await signedInActor(client, { pathname: '/', preload: false })
    client.setQueryData(['documents'], 'theirs')
    forgetPerson(client)
    vi.mocked(getSessionFn).mockResolvedValue(null)
    expect(
      await signedInActor(client, { pathname: '/', preload: false }),
    ).toBeNull()
    expect(client.getQueryData(['documents'])).toBeUndefined()
  })
})
