import { beforeEach, describe, expect, it, vi } from 'vitest'

import { answerAgent, whoAsks } from '@/features/agents/approval-client'
import { authClient } from '@/features/auth/auth-client'

vi.mock('@/features/auth/auth-client', () => ({
  authClient: { $fetch: vi.fn() },
}))

const send = vi.mocked(authClient.$fetch)
const AGENT = 'https://agent.example/client.json'

beforeEach(() => {
  send.mockReset()
})

describe('whoAsks', () => {
  it('is the name the agent gives itself, or its address', async () => {
    send.mockResolvedValueOnce({ data: { client_name: 'Helper' }, error: null })
    expect(await whoAsks(AGENT)).toBe('Helper')
    send.mockResolvedValueOnce({ data: {}, error: null })
    expect(await whoAsks(AGENT)).toBe(AGENT)
  })

  it('fails when nobody is known at the address', async () => {
    send.mockResolvedValue({
      data: null,
      error: { status: 404, statusText: 'Not Found' },
    })
    await expect(whoAsks(AGENT)).rejects.toThrow('could not find out')
  })
})

describe('answerAgent', () => {
  it.each([
    [['read'], { accept: true, scope: 'read' }],
    [null, { accept: false }],
  ])(
    'passes on the answer %j with the request as it came',
    async (scopes, body) => {
      send.mockResolvedValue({
        data: { redirect: true, url: '/' },
        error: null,
      })
      await answerAgent({ request: 'a=b&sig=c', scopes })
      expect(send).toHaveBeenCalledWith('/oauth2/consent', {
        method: 'POST',
        body: { oauth_query: 'a=b&sig=c', ...body },
      })
    },
  )

  it('says what to do when it was refused', async () => {
    send.mockResolvedValue({
      data: null,
      error: { status: 400, statusText: 'Bad Request' },
    })
    await expect(answerAgent({ request: 'a=b', scopes: null })).rejects.toThrow(
      'connect again',
    )
  })
})
