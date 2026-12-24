import { createResourceServerChallenge } from '@better-auth/oauth-provider'
import { requireMcpAuth } from '@better-auth/mcp'
import { APIError, isAPIError } from 'better-auth/api'
import { z } from 'zod'

import { AgentScope } from '@/features/agents/agent'

import type { AgentDirectory, AgentToken } from '../domain/agent.ts'
import { mcpAddress } from './agent-plugins.ts'
import type { createAuthInstance } from './auth-instance.ts'

/** What an agent that was told to sign in should ask for. */
const ASK_FOR = [AgentScope.Read, AgentScope.Write]
const REMOVED = 'This agent is no longer approved.'

const claimsSchema = z.object({
  sub: z.string(),
  azp: z.string(),
  scope: z.string(),
  iat: z.number(),
})

function tokenOf(claims: unknown): AgentToken {
  const { sub, azp, scope, iat } = claimsSchema.parse(claims)
  return { userId: sub, address: azp, scopes: scope.split(' '), issuedAt: iat }
}

/** Checks the tokens Better Auth's OAuth server gave to agents, and finds out who an agent is. */
export class AgentSignIn implements AgentDirectory {
  readonly #auth: ReturnType<typeof createAuthInstance>
  readonly #resource: string

  constructor(auth: ReturnType<typeof createAuthInstance>, baseUrl: string) {
    this.#auth = auth
    this.#resource = mcpAddress(baseUrl)
  }

  /**
   * Runs a request whose token is good. Any other is answered with how to get
   * one, as is one whose `run` returns null: its agent was removed.
   */
  withAgent(
    request: Request,
    run: (agent: AgentToken) => Promise<Response | null>,
  ): Promise<Response> {
    const answer = requireMcpAuth(
      this.#auth,
      async (_request, claims) =>
        (await run(tokenOf(claims))) ?? this.#signInAgain(request),
      { resource: this.#resource, challengeScopes: ASK_FOR },
    )
    return answer(request)
  }

  async findAgent(address: string): Promise<{ name: string } | null> {
    try {
      return await this.#auth.api.findAgent({ query: { address } })
    } catch (error) {
      if (isAPIError(error)) return null
      throw error
    }
  }

  #signInAgain(request: Request): Response {
    const error = new APIError('UNAUTHORIZED', {
      message: REMOVED,
      error: 'invalid_token',
      error_description: REMOVED,
    })
    const challenge = createResourceServerChallenge(error, this.#resource, {
      challengeScopes: ASK_FOR,
      request,
    })
    if (challenge === undefined) throw error
    return Response.json(
      { jsonrpc: '2.0', error: { code: -32_000, message: REMOVED }, id: null },
      { status: challenge.statusCode, headers: new Headers(challenge.headers) },
    )
  }
}
