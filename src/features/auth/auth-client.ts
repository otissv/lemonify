import { createAuthClient } from 'better-auth/react'

import { APPROVE_AGENT_PATH } from '@/features/agents/agent-addresses'
import { addressWithRequest } from '@/features/agents/agent-request'
import { authFailureMessage } from '@/features/auth/auth-errors'
import { RESET_PASSWORD_PATH } from '@/features/app/page-paths'

/** Talks to the sign-in routes under `/api/auth` on the same origin. */
export const authClient = createAuthClient()

export type AuthResult = { error: string | null }
/** Signing in for an agent's request: the browser goes on to the approval by itself, so the page must not go elsewhere. */
type GoesOn = { goesOn: boolean }
export type SignInResult = AuthResult &
  GoesOn & {
    /** The password was right but the email has not been confirmed. */
    unverified: boolean
  }
export type SignUpResult = AuthResult &
  GoesOn & {
    /** The account exists but cannot be used until the emailed link is followed. */
    confirmEmail: boolean
  }

export const EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED'
const HOME_PATH = '/'

/** Where an emailed link leads: back to the agent's request, when the person came to answer one. */
function afterEmail(request: string | undefined): string {
  return request === undefined
    ? HOME_PATH
    : addressWithRequest(APPROVE_AGENT_PATH, request)
}

const SIGN_IN_FAILED = 'Could not sign in. Check your email and password.'
const SIGN_UP_FAILED = 'Could not create the account. Try again.'
const EMAIL_FAILED = 'Could not send the email. Try again in a few minutes.'
const RESET_FAILED = 'Could not change the password. Ask for a new link.'

function failure(
  error: { code?: string; message?: string } | null,
  fallback: string,
): AuthResult {
  return { error: error === null ? null : authFailureMessage(error, fallback) }
}

/** What Better Auth goes on with once the person is signed in; its client follows the address it answers. */
function goingOn(request: string | undefined): { oauth_query?: string } {
  return request === undefined ? {} : { oauth_query: request }
}

function isGoingOn(data: object | null): boolean {
  return data !== null && 'redirect' in data && data.redirect === true
}

export async function signInWithEmail(
  email: string,
  password: string,
  request?: string,
): Promise<SignInResult> {
  const { data, error } = await authClient.signIn.email({
    email,
    password,
    callbackURL: afterEmail(request),
    ...goingOn(request),
  })
  return {
    ...failure(error, SIGN_IN_FAILED),
    unverified: error?.code === EMAIL_NOT_VERIFIED,
    goesOn: request !== undefined && isGoingOn(data),
  }
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string,
  request?: string,
): Promise<SignUpResult> {
  const { data, error } = await authClient.signUp.email({
    name,
    email,
    password,
    callbackURL: afterEmail(request),
    ...goingOn(request),
  })
  return {
    ...failure(error, SIGN_UP_FAILED),
    confirmEmail: error === null && data?.token === null,
    goesOn: request !== undefined && isGoingOn(data),
  }
}

/** Asks for a reset link. The answer is the same whether or not the address has an account. */
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  const { error } = await authClient.requestPasswordReset({
    email,
    redirectTo: RESET_PASSWORD_PATH,
  })
  return failure(error, EMAIL_FAILED)
}

export async function resetPassword(
  token: string,
  newPassword: string,
): Promise<AuthResult> {
  const { error } = await authClient.resetPassword({ token, newPassword })
  return failure(error, RESET_FAILED)
}

export async function resendVerificationEmail(
  email: string,
  request?: string,
): Promise<AuthResult> {
  const { error } = await authClient.sendVerificationEmail({
    email,
    callbackURL: afterEmail(request),
  })
  return failure(error, EMAIL_FAILED)
}

export async function signOut(): Promise<void> {
  await authClient.signOut()
}
