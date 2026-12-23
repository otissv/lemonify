import { ORPCError } from '@orpc/client'

import type { ErrorCode } from '@/features/api/error-codes'
import { appApi } from '@/features/api/app-api'
import type { AuthOptions, Me } from '@/features/auth/auth-view'

const SIGNED_OUT: ErrorCode = 'sign_in_required'

/** Who is signed in, or null when nobody is. */
export async function getMe(): Promise<Me | null> {
  try {
    return await appApi.users.me()
  } catch (error) {
    if (error instanceof ORPCError && error.code === SIGNED_OUT) return null
    throw error
  }
}

export function getAuthOptions(): Promise<AuthOptions> {
  return appApi.auth.options()
}
