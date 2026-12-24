import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { answerAgent, whoAsks } from '@/features/agents/approval-client'
import { ApproveAgentPage } from '@/features/agents/approve-agent-page'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/agents/approval-client', () => ({
  answerAgent: vi.fn(),
  whoAsks: vi.fn(),
}))

const answer = vi.mocked(answerAgent)
const who = vi.mocked(whoAsks)
const LATER = String(Math.floor(Date.now() / 1000) + 600)

function requestOf(more: Record<string, string> = {}): string {
  return new URLSearchParams({
    client_id: 'https://agent.example/client.json',
    redirect_uri: 'https://app.example/callback',
    scope: 'read write offline_access',
    exp: LATER,
    sig: 's',
    ...more,
  }).toString()
}

function show(request: string | undefined): void {
  renderWithQuery(<ApproveAgentPage request={request} person="Ann" />)
}

const button = (name: string) => screen.findByRole('button', { name })

beforeEach(() => {
  vi.resetAllMocks()
  who.mockResolvedValue('Helper')
  answer.mockResolvedValue(undefined)
})

describe('ApproveAgentPage', () => {
  it('says who asks, for whom, who published it and where the answer goes', async () => {
    show(requestOf())
    expect(
      await screen.findByRole('heading', { name: 'Let Helper act for you?' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/as Ann/)).toBeInTheDocument()
    expect(screen.getByText('agent.example')).toBeInTheDocument()
    expect(screen.getByText('app.example')).toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('approves what was asked for, the request untouched', async () => {
    const request = requestOf()
    show(request)
    await userEvent.click(await button('Approve'))
    expect(answer.mock.calls[0]?.[0]).toEqual({
      request,
      scopes: ['read', 'write', 'offline_access'],
    })
    expect(
      await screen.findByText('Going back to app.example…'),
    ).toBeInTheDocument()
    expect(await button('Approve')).toBeDisabled()
  })

  it('can allow less than was asked for', async () => {
    show(requestOf())
    await userEvent.click(
      await screen.findByRole('radio', { name: /Read only/ }),
    )
    await userEvent.click(await button('Approve'))
    expect(answer.mock.calls[0]?.[0].scopes).toEqual(['read', 'offline_access'])
  })

  it('never offers more than was asked for', async () => {
    show(requestOf({ scope: 'read' }))
    await userEvent.click(await button('Approve'))
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(answer.mock.calls[0]?.[0].scopes).toEqual(['read'])
  })

  it('refuses', async () => {
    const request = requestOf()
    show(request)
    await userEvent.click(await button('Refuse'))
    expect(answer.mock.calls[0]?.[0]).toEqual({ request, scopes: null })
  })

  it('warns when the answer goes to a program on the person’s own computer', async () => {
    show(requestOf({ redirect_uri: 'http://127.0.0.1:8123/callback' }))
    expect(await screen.findByRole('note')).toHaveTextContent(
      'a program on your own computer',
    )
    expect(screen.getByText('127.0.0.1:8123')).toBeInTheDocument()
  })

  it('cannot be approved when nobody knows who asks', async () => {
    who.mockRejectedValue(new Error('Nobody knows.'))
    show(requestOf())
    expect(await screen.findByRole('alert')).toHaveTextContent('Nobody knows.')
    expect(
      screen.queryByRole('button', { name: 'Approve' }),
    ).not.toBeInTheDocument()
    expect(await button('Refuse')).toBeEnabled()
  })

  it('says when the answer could not be passed on, and lets them try again', async () => {
    answer.mockRejectedValue(new Error('Connect again.'))
    show(requestOf())
    await userEvent.click(await button('Approve'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Connect again.')
    expect(await button('Approve')).toBeEnabled()
  })

  it.each([
    ['no request', undefined],
    ['nonsense', 'a=b'],
    ['one that is over', requestOf({ exp: '1000' })],
  ])('asks nothing for %s', (_what, request) => {
    show(request)
    expect(
      screen.getByRole('heading', { name: 'This request is over' }),
    ).toBeInTheDocument()
    expect(who).not.toHaveBeenCalled()
  })
})
