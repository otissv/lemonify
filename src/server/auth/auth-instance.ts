import { betterAuth } from 'better-auth'
import type { BetterAuthOptions } from 'better-auth'
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider'

import { MIN_PASSWORD_LENGTH } from '@/features/auth/password-rules'

import { passwordResetEmail, verificationEmail } from '../email/auth-emails.ts'
import type { AuthEmail } from '../email/auth-emails.ts'
import type { EmailSender } from '../email/email-sender.ts'
import type { Logger } from '../http/logger.ts'
import {
  AGENT_PROBLEM_PATH,
  UNUSED_ROUTES,
  agentPlugins,
} from './agent-plugins.ts'

export type AuthDatabase = NonNullable<BetterAuthOptions['database']>

export type AccountOptions = {
  secret: string
  baseUrl: string
  trustedOrigins: string[]
  /** Where verification and password-reset emails go; null turns both off. */
  email: EmailSender | null
  logger: Logger
}

export type AuthInstanceOptions = AccountOptions & {
  /** Told who approved an agent on the website, or changed what one may do, and the agent's address. */
  onAgentApproved: (userId: string, address: string) => Promise<void>
  /** Told who signed in, however they did. */
  onSignedIn: (userId: string) => Promise<void>
  /** Reads what an agent publishes about itself; a test stands in for the internet. */
  fetchAgentMetadata?: ClientMetadataResourceFetch
}

const COOKIE_PREFIX = 'lemonify'
const MAX_PASSWORD_LENGTH = 128
/** How long an emailed link works. */
export const EMAIL_LINK_SECONDS = 3600
const SECONDS_PER_MINUTE = 60

type Recipient = { name: string; email: string }

/**
 * Sends in the background and only logs a failure. Awaiting would make the
 * response slower for an address that has an account than for one that does
 * not, which tells a stranger who is registered.
 */
function deliverInBackground(
  options: AccountOptions,
  sender: EmailSender,
  kind: string,
  recipient: Recipient,
  build: (input: Parameters<typeof verificationEmail>[0]) => AuthEmail,
  url: string,
): void {
  const content = build({
    name: recipient.name,
    url,
    expiresInMinutes: EMAIL_LINK_SECONDS / SECONDS_PER_MINUTE,
  })
  sender.send({ to: recipient.email, ...content }).catch((error: unknown) => {
    options.logger.error('email could not be sent', {
      kind,
      reason: error instanceof Error ? error.message : String(error),
    })
  })
}

function accountOptions(database: AuthDatabase, options: AccountOptions) {
  const sender = options.email
  return {
    database,
    secret: options.secret,
    baseURL: options.baseUrl,
    trustedOrigins: options.trustedOrigins,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: sender !== null,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      resetPasswordTokenExpiresIn: EMAIL_LINK_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword:
        sender === null
          ? undefined
          : async ({ user, url }) => {
              deliverInBackground(
                options,
                sender,
                'password reset',
                user,
                passwordResetEmail,
                url,
              )
            },
    },
    emailVerification:
      sender === null
        ? undefined
        : {
            sendOnSignUp: true,
            autoSignInAfterVerification: true,
            expiresIn: EMAIL_LINK_SECONDS,
            sendVerificationEmail: async ({ user, url }) => {
              deliverInBackground(
                options,
                sender,
                'verification',
                user,
                verificationEmail,
                url,
              )
            },
          },
    // Its own limiter turns on in production but cannot see a visitor's address, so it would put
    // every visitor in one bucket and lock them all out together. The app's guard in front of these
    // routes limits them by each visitor's real address instead (src/server/http/auth-guard.ts).
    rateLimit: { enabled: false },
    advanced: { cookiePrefix: COOKIE_PREFIX },
  } satisfies BetterAuthOptions
}

/** Accounts alone, for callers that never answer a request. */
export function createAccountInstance(
  database: AuthDatabase,
  options: AccountOptions,
) {
  return betterAuth(accountOptions(database, options))
}

/** Accounts, and the OAuth server that signs agents in. */
export function createAuthInstance(
  database: AuthDatabase,
  options: AuthInstanceOptions,
) {
  return betterAuth({
    ...accountOptions(database, options),
    disabledPaths: [...UNUSED_ROUTES],
    databaseHooks: {
      session: {
        create: { after: ({ userId }) => options.onSignedIn(userId) },
      },
    },
    onAPIError: { errorURL: new URL(AGENT_PROBLEM_PATH, options.baseUrl).href },
    plugins: agentPlugins(options),
  })
}
