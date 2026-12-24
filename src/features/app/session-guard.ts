import { redirect } from '@tanstack/react-router'

import {
  AGENT_PROBLEM_PATH,
  APPROVE_AGENT_PATH,
} from '@/features/agents/agent-addresses'
import { REQUEST_NAME, requestIn } from '@/features/agents/agent-request'
import { DEVELOPERS_PATH } from '@/features/api-docs/developers-path'
import { RESET_PASSWORD_PATH, SIGN_IN_PATH } from '@/features/app/page-paths'
import type { Me } from '@/features/auth/auth-view'

/** Pages that work with nobody signed in, and that a signed-in User has no use for. */
const SIGNED_OUT_PATHS: ReadonlySet<string> = new Set([
  SIGN_IN_PATH,
  RESET_PASSWORD_PATH,
])

/** Pages for anyone. */
const PUBLIC_PATHS: ReadonlySet<string> = new Set([
  DEVELOPERS_PATH,
  AGENT_PROBLEM_PATH,
])

/** Whether a page is shown by itself, outside the app shell, even to a signed-in User. */
export function standsAlone(pathname: string): boolean {
  return (
    PUBLIC_PATHS.has(pathname) ||
    SIGNED_OUT_PATHS.has(pathname) ||
    pathname === APPROVE_AGENT_PATH
  )
}

/**
 * Where a visitor must go for the page they asked for: nobody signed in
 * goes to the sign-in page, and a signed-in User never sees it. A public page
 * is for both. An agent's request goes along to the sign-in page, and can ask
 * even a signed-in User to sign in again.
 */
export function guardSession(
  me: Me | null,
  { pathname, search }: { pathname: string; search: Record<string, unknown> },
): void {
  if (PUBLIC_PATHS.has(pathname)) return
  const isSignedOutPage = SIGNED_OUT_PATHS.has(pathname)
  const request = requestIn(search)
  if (me === null) {
    if (isSignedOutPage) return
    const isAsked = pathname === APPROVE_AGENT_PATH && request !== undefined
    throw redirect({
      to: SIGN_IN_PATH,
      search: isAsked ? { [REQUEST_NAME]: request } : {},
    })
  }
  if (pathname === SIGN_IN_PATH && request !== undefined) return
  if (isSignedOutPage) throw redirect({ to: '/' })
}
