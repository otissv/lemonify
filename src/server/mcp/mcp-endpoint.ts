import {
  createMcpHandler,
  createRequestStateCodec,
} from '@modelcontextprotocol/server'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { Through } from '@/features/activity/activity'
import { AgentScope } from '@/features/agents/agent'
import { MCP_PATH } from '@/features/agents/agent-addresses'
import { KeyAccess } from '@/features/api-keys/api-key'
import { REQUEST_ID_HEADER } from '@/features/api/endpoint'

import type { AuthGateway } from '../auth/auth-gateway.ts'
import type { AgentHolder, AgentReader, AgentToken } from '../domain/agent.ts'
import type { AgentHandlers } from '../handlers/agent-handlers.ts'
import { describeFailure } from '../http/client-error.ts'
import { charge, guardAddress } from '../http/guard.ts'
import type { Logger } from '../http/logger.ts'
import { inRequest, withCaller } from '../http/request-scope.ts'
import { withHeaders } from '../limits/limit-headers.ts'
import type { RateLimiter } from '../limits/rate-limiter.ts'
import type { RequestCounter } from '../metrics/request-metrics.ts'
import { agentServer } from './agent-server.ts'
import type { AskedQuestion } from './confirmation.ts'
import { AGENT_TOOLS } from './agent-tools.ts'
import type { AgentTool } from './agent-tool.ts'
import { MAX_IMAGE_BYTES } from './tools/library-tools.ts'

/** How long a person has to answer a question before the tool must be called again. */
const QUESTION_LASTS_SECONDS = 600
/** An image in base64, with room for the rest of the request. */
const MAX_REQUEST_BYTES = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 1024 * 1024
const ONLY_METHOD = 'POST'
const SERVER_ERROR = -32_000
const JSON_TYPE = 'application/json'
/** Nothing here changes while a client listens, so few need to. */
const MOST_LISTENING = 100

export type McpEndpointDependencies = {
  auth: Pick<AuthGateway, 'withAgent'>
  agents: AgentReader
  handlers: AgentHandlers
  rateLimiter: RateLimiter
  logger: Logger
  metrics: RequestCounter
  siteUrl: string
  /** Signs the questions a person is asked; the same on every server, since any may get the answer. */
  questionKey: Uint8Array
  tools?: ReadonlyArray<AgentTool>
}

export type McpEndpoint = {
  handle(request: Request, address: string): Promise<Response>
  close(): Promise<void>
}

const holderSchema = z.object({
  actor: z.object({ userId: z.string(), name: z.string() }),
  agentId: z.string(),
  name: z.string(),
  access: z.enum(KeyAccess),
})

const SCOPES: Record<KeyAccess, string[]> = {
  [KeyAccess.Read]: [AgentScope.Read],
  [KeyAccess.Full]: [AgentScope.Read, AgentScope.Write],
}

function holderOf(auth: AuthInfo | undefined): AgentHolder {
  return holderSchema.parse(auth?.extra?.holder)
}

/** A refusal before the request is read, in the shape MCP clients expect of any answer. */
function refused(status: number, message: string): Response {
  return Response.json(
    { jsonrpc: '2.0', error: { code: SERVER_ERROR, message }, id: null },
    { status, headers: { 'Content-Type': JSON_TYPE } },
  )
}

/**
 * The address agents use, by the MCP specification of 2026-07-28 (decision 15
 * of the API design). Each request stands alone: its address is held to a
 * limit, its token is checked, its agent must still be approved, and what it
 * costs comes from that agent's own limits. No session is kept.
 */
export function createMcpEndpoint(deps: McpEndpointDependencies): McpEndpoint {
  const { auth, agents, logger, rateLimiter, siteUrl } = deps
  const { tools = AGENT_TOOLS } = deps
  const questions = createRequestStateCodec<AskedQuestion>({
    key: deps.questionKey,
    ttlSeconds: QUESTION_LASTS_SECONDS,
    bind: ({ http }) => holderOf(http?.authInfo).agentId,
  })
  const handler = createMcpHandler(
    ({ authInfo }) =>
      agentServer({ ...deps, tools, questions }, holderOf(authInfo)),
    {
      maxRequestBodySize: MAX_REQUEST_BYTES,
      maxSubscriptions: MOST_LISTENING,
      onerror: ({ message }) => logger.warn('MCP', { detail: message }),
      logger: {
        warn: (detail) => logger.warn('MCP', { detail: String(detail) }),
      },
    },
  )
  const resource = new URL(MCP_PATH, siteUrl)

  async function serve(
    request: Request,
    token: AgentToken,
    answer: Headers,
  ): Promise<Response | null> {
    const holder = await agents.holderOf(token)
    if (holder === null) return null
    const { agentId, access, name } = holder
    await charge(deps, `agent:${agentId}`, [{ kind: 'default' }], answer)
    const authInfo: AuthInfo = {
      token: '',
      clientId: token.address,
      scopes: SCOPES[access],
      resource,
      extra: { holder },
    }
    const by = { id: agentId, name }
    return withCaller({ through: Through.Agent, by }, () =>
      handler.fetch(request, { authInfo }),
    )
  }

  async function answered(
    request: Request,
    address: string,
    answer: Headers,
  ): Promise<Response> {
    const { headers, method } = request
    try {
      await guardAddress(
        { rateLimiter },
        { headers, address, answer },
        'default',
      )
      if (method !== ONLY_METHOD) {
        answer.set('Allow', ONLY_METHOD)
        return refused(405, 'Send a POST request.')
      }
      return await auth.withAgent(request, (token) =>
        serve(request, token, answer),
      )
    } catch (error) {
      const { status, message } = describeFailure(error, logger, {
        path: MCP_PATH,
      })
      return refused(status, message)
    }
  }

  return {
    handle: (request, address) =>
      inRequest(async (requestId) => {
        const answer = new Headers({ [REQUEST_ID_HEADER]: requestId })
        const started = Date.now()
        const response = await answered(request, address, answer)
        deps.metrics.answered({
          method: request.method,
          route: MCP_PATH,
          status: response.status,
          ms: Date.now() - started,
          isTimeOwn: false,
        })
        return withHeaders(response, answer)
      }),
    close: () => handler.close(),
  }
}
