import { redirect } from '@tanstack/react-router'

import { DEVELOPERS_PATH } from '@/features/api-docs/developers-path'
import type { Me } from '@/features/auth/auth-view'

export const SIGN_IN_PATH = '/sign-in'
export const RESET_PASSWORD_PATH = '/reset-password'

/** Pages that work with nobody signed in, and that a signed-in User has no use for. */
const SIGNED_OUT_PATHS: ReadonlySet<string> = new Set([
  SIGN_IN_PATH,
  RESET_PASSWORD_PATH,
])

/** Pages for anyone, which stand alone, outside the app shell. */
const PUBLIC_PATHS: ReadonlySet<string> = new Set([DEVELOPERS_PATH])

export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname)
}

/**
 * Where a visitor must go for the page they asked for: nobody signed in
 * goes to the sign-in page, and a signed-in User never sees it. A public page
 * is for both.
 */
export function guardSession(me: Me | null, pathname: string): void {
  if (isPublicPage(pathname)) return
  const signedOutPage = SIGNED_OUT_PATHS.has(pathname)
  if (me === null && !signedOutPage) throw redirect({ to: SIGN_IN_PATH })
  if (me !== null && signedOutPage) throw redirect({ to: '/' })
}
