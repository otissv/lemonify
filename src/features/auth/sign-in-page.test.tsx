import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { signInWithEmail } from '@/features/auth/auth-client'
import { SignInPage } from '@/features/auth/sign-in-page'
import { renderWithQuery } from '@/test/render-with-query'

const router = vi.hoisted(() => ({ invalidate: vi.fn(), navigate: vi.fn() }))

vi.mock('@tanstack/react-router', () => ({ useRouter: () => router }))
vi.mock('@/features/auth/auth-client', () => ({
  requestPasswordReset: vi.fn(),
  resendVerificationEmail: vi.fn(),
  signInWithEmail: vi.fn(),
  signUpWithEmail: vi.fn(),
}))

const signIn = vi.mocked(signInWithEmail)
const DONE = { error: null, unverified: false, goesOn: false }

function requestUntil(seconds: number): string {
  return new URLSearchParams({
    client_id: 'https://agent.example/client.json',
    redirect_uri: 'https://agent.example/callback',
    exp: String(seconds),
  }).toString()
}
const OPEN = requestUntil(Math.floor(Date.now() / 1000) + 600)
const OVER = requestUntil(1000)

async function signInTo(request?: string): Promise<void> {
  renderWithQuery(<SignInPage emailEnabled={false} request={request} />)
  await userEvent.type(screen.getByLabelText('Email'), 'a@x.com')
  await userEvent.type(screen.getByLabelText('Password'), 'pw{Enter}')
}

beforeEach(() => {
  vi.resetAllMocks()
  signIn.mockResolvedValue(DONE)
})

describe('SignInPage', () => {
  it('opens the app once signed in', async () => {
    await signInTo()
    expect(signIn).toHaveBeenCalledWith('a@x.com', 'pw', undefined)
    await waitFor(() => {
      expect(router.navigate).toHaveBeenCalledWith({ to: '/' })
    })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('says which agent asks, and leaves going on to the approval to the server', async () => {
    signIn.mockResolvedValue({ ...DONE, goesOn: true })
    await signInTo(OPEN)
    expect(screen.getByRole('note')).toHaveTextContent('agent.example')
    expect(signIn).toHaveBeenCalledWith('a@x.com', 'pw', OPEN)
    expect(router.navigate).not.toHaveBeenCalled()
  })

  it('still signs in when the agent’s request is over, and says so', async () => {
    await signInTo(OVER)
    expect(screen.getByRole('note')).toHaveTextContent('connect again')
    expect(signIn).toHaveBeenCalledWith('a@x.com', 'pw', undefined)
    await waitFor(() => {
      expect(router.navigate).toHaveBeenCalledWith({ to: '/' })
    })
  })
})
