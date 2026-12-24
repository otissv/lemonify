import { z } from 'zod'

import { authClient } from '@/features/auth/auth-client'

/** The website's calls about an agent that asks to act for the person. They go to the sign-in routes, whose OAuth server keeps the request. */

const UNKNOWN = 'Lemonify could not find out who is asking.'
const NOT_ANSWERED =
  'Your answer could not be passed on. Go back to the app and connect again.'

const askingAgentSchema = z.object({ client_name: z.string().optional() })

/** What the agent calls itself; its address when it gives no name. */
export async function whoAsks(
  address: string,
  signal?: AbortSignal,
): Promise<string> {
  const { data, error } = await authClient.$fetch('/oauth2/public-client', {
    query: { client_id: address },
    signal,
  })
  const agent = askingAgentSchema.safeParse(data)
  if (error !== null || !agent.success) throw new Error(UNKNOWN)
  return agent.data.client_name ?? address
}

export type AgentAnswer = {
  /** The request as it came, signature and all. */
  request: string
  /** What the person allows of what was asked; null when they refuse. */
  scopes: ReadonlyArray<string> | null
}

/** Keeps the person's answer. The browser then goes back to the agent by itself: the sign-in client follows the address in the reply. */
export async function answerAgent({
  request,
  scopes,
}: AgentAnswer): Promise<void> {
  const { error } = await authClient.$fetch('/oauth2/consent', {
    method: 'POST',
    body: {
      oauth_query: request,
      accept: scopes !== null,
      ...(scopes === null ? {} : { scope: scopes.join(' ') }),
    },
  })
  if (error !== null) throw new Error(NOT_ANSWERED)
}
