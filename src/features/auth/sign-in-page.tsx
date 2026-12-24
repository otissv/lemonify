import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'

import { isOpen, readRequest } from '@/features/agents/agent-request'
import {
  requestPasswordReset,
  resendVerificationEmail,
  signInWithEmail,
  signUpWithEmail,
} from '@/features/auth/auth-client'
import { forgetPerson } from '@/features/auth/session-query'
import { SignInForm } from '@/features/auth/sign-in-form'
import type { SignInOutcome, SignUpOutcome } from '@/features/auth/sign-in-form'

export type SignInPageProps = {
  emailEnabled: boolean
  /** What an agent asked for, when the person signs in to answer it. */
  request?: string | undefined
}

/** The request, while it can still be answered; after that the person only signs in. */
function openRequest(request: string | undefined): string | undefined {
  const isStillOpen = request !== undefined && isOpen(readRequest(request))
  return isStillOpen ? request : undefined
}

interface AskedForProps {
  request: string
}

function AskedFor({ request }: AskedForProps): React.JSX.Element {
  const asked = readRequest(request)
  return (
    <p
      role="note"
      className="w-full max-w-sm rounded-md border p-3 text-body-md"
    >
      {isOpen(asked)
        ? `An AI agent from ${asked.address.host} asks to act for you. Sign in to decide.`
        : 'The agent’s request is over. Go back to the app and connect again.'}
    </p>
  )
}

export function SignInPage({
  emailEnabled,
  request,
}: SignInPageProps): React.JSX.Element {
  const router = useRouter()
  const client = useQueryClient()

  const enter = useCallback(async (): Promise<void> => {
    forgetPerson(client)
    await router.invalidate()
    await router.navigate({ to: '/' })
  }, [client, router])

  const handleSignIn = useCallback(
    async (email: string, password: string): Promise<SignInOutcome> => {
      const result = await signInWithEmail(
        email,
        password,
        openRequest(request),
      )
      if (result.error === null && !result.goesOn) await enter()
      return result
    },
    [enter, request],
  )

  const handleSignUp = useCallback(
    async (
      name: string,
      email: string,
      password: string,
    ): Promise<SignUpOutcome> => {
      const result = await signUpWithEmail(
        name,
        email,
        password,
        openRequest(request),
      )
      if (result.error === null && !result.confirmEmail && !result.goesOn) {
        await enter()
      }
      return result
    },
    [enter, request],
  )

  const handleForgotPassword = useCallback(
    async (email: string): Promise<string | null> =>
      (await requestPasswordReset(email)).error,
    [],
  )

  const handleResendVerification = useCallback(
    async (email: string): Promise<string | null> =>
      (await resendVerificationEmail(email, openRequest(request))).error,
    [request],
  )

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-4">
      {request !== undefined && <AskedFor request={request} />}
      <SignInForm
        emailEnabled={emailEnabled}
        onSignIn={handleSignIn}
        onSignUp={handleSignUp}
        onForgotPassword={handleForgotPassword}
        onResendVerification={handleResendVerification}
      />
    </main>
  )
}
