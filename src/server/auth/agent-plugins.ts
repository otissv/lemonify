import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { mcp } from '@better-auth/mcp'
import { getOAuthProviderApi } from '@better-auth/oauth-provider'
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider'
import type { BetterAuthPlugin } from 'better-auth'
import {
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from 'better-auth/api'
import { jwt } from 'better-auth/plugins'
import { z } from 'zod'

import {
  AGENT_PROBLEM_PATH,
  APPROVE_AGENT_PATH,
  MCP_PATH,
} from '@/features/agents/agent-addresses'
import { returnsToOwnComputer } from '@/features/agents/agent-request'
import { SIGN_IN_PATH } from '@/features/app/page-paths'
import { AgentScope, STAY_SIGNED_IN_SCOPE } from '@/features/agents/agent'

export { AGENT_PROBLEM_PATH }

type AgentPluginOptions = {
  baseUrl: string
  onAgentApproved: (userId: string, address: string) => Promise<void>
  fetchAgentMetadata?: ClientMetadataResourceFetch
}

const CONSENT_ROUTE = '/oauth2/consent'
const AUTHORIZE_ROUTE = '/oauth2/authorize'
const UNKNOWN_AGENT = 'invalid_client'

/**
 * Routes of Better Auth's OAuth server that this website has no use for.
 * People see and remove their agents through the API, agents say who they are
 * by an address they publish, and no route hands out the website's own tokens.
 */
export const UNUSED_ROUTES = [
  '/token',
  '/oauth2/register',
  '/oauth2/create-client',
  '/oauth2/update-client',
  '/oauth2/delete-client',
  '/oauth2/get-client',
  '/oauth2/get-clients',
  '/oauth2/client/rotate-secret',
  '/oauth2/client/rotate-keys',
  '/oauth2/public-client-prelogin',
  '/oauth2/get-consent',
  '/oauth2/get-consents',
  '/oauth2/update-consent',
  '/oauth2/delete-consent',
  '/oauth2/userinfo',
  '/oauth2/end-session',
  '/oauth2/end-session/confirm',
  '/oauth2/continue',
] as const

/** The address of the MCP endpoint, which every token an agent is given is for. */
export function mcpAddress(baseUrl: string): string {
  return new URL(MCP_PATH, baseUrl).href
}

/** Finds out who an agent is, for the services: it has no address, so nobody can ask it from outside. */
function agentLookup() {
  return {
    id: 'agent-lookup',
    endpoints: {
      findAgent: createAuthEndpoint(
        { method: 'GET', query: z.object({ address: z.string() }) },
        async (ctx) => {
          const provider = ctx.context.getPlugin('oauth-provider')
          if (provider === null)
            throw new Error('The OAuth server is not set up.')
          const api = getOAuthProviderApi(ctx, provider.options)
          const client = await api.getClient(ctx.query.address)
          if (client === null || client.disabled === true) return null
          return { name: client.name ?? ctx.query.address }
        },
      ),
    },
  } satisfies BetterAuthPlugin
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** The address of the agent whose request a person answered. */
function agentIn(request: unknown): string | null {
  return new URLSearchParams(text(request)).get('client_id')
}

/** Says who approved which agent, once the approval is kept. */
function approvalNews(onApproved: AgentPluginOptions['onAgentApproved']) {
  return {
    id: 'agent-approval-news',
    hooks: {
      after: [
        {
          matcher: ({ path }) => path === CONSENT_ROUTE,
          handler: createAuthMiddleware(async (ctx) => {
            if (ctx.body?.accept !== true) return
            if (isAPIError(ctx.context.returned)) return
            const session = await getSessionFromCtx(ctx)
            const address = agentIn(ctx.body.oauth_query)
            if (session === null || address === null) return
            await onApproved(session.user.id, address)
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

/** What an agent asks for, made to ask the person whatever they approved before. */
function askingThePerson(prompt: unknown): string {
  const asked = new Set(text(prompt).split(' ').filter(Boolean))
  asked.delete('none')
  return [...asked.add('consent')].join(' ')
}

/**
 * Better Auth asks once and then lets an approved agent straight back in. Any
 * program on the person's own computer can say it is such an agent and listen
 * for the answer, so there the person is asked every time (RFC 8252, 8.6).
 * Only the agent's own request is changed: Better Auth runs this route again
 * by itself once the person has answered.
 */
function askEachTime() {
  return {
    id: 'agent-ask-each-time',
    hooks: {
      before: [
        {
          matcher: ({ path, request }) =>
            path === AUTHORIZE_ROUTE &&
            request !== undefined &&
            new URL(request.url).pathname.endsWith(AUTHORIZE_ROUTE),
          handler: createAuthMiddleware(async (ctx) => {
            const part = ctx.method === 'POST' ? 'body' : 'query'
            const asked: Record<string, unknown> = ctx[part] ?? {}
            const returnsTo = URL.parse(text(asked.redirect_uri))
            if (returnsTo !== null && !returnsToOwnComputer(returnsTo)) return
            const prompt = askingThePerson(asked.prompt)
            return { context: { [part]: { ...asked, prompt } } }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

/**
 * A person comes to this route in their browser, so what Better Auth would
 * answer in JSON, such as an agent whose address says nothing, goes to our
 * page about it.
 */
function problemPage(baseUrl: string) {
  return {
    id: 'agent-problem-page',
    hooks: {
      after: [
        {
          matcher: ({ path }) => path === AUTHORIZE_ROUTE,
          handler: createAuthMiddleware(async (ctx) => {
            const { returned } = ctx.context
            if (!isAPIError(returned) || returned.statusCode < 400) return
            const error = returned.body?.error
            const page = new URL(AGENT_PROBLEM_PATH, baseUrl)
            page.searchParams.set(
              'error',
              typeof error === 'string' ? error : UNKNOWN_AGENT,
            )
            // Better Auth keeps the refusal's status for anything but a whole Response.
            return new Response(null, {
              status: 302,
              headers: { location: page.href },
            })
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

/**
 * Signs agents in over OAuth, as the MCP specification of 2026-07-28 asks
 * (decision 23 of the API design). An agent is known by a web address it
 * publishes; nobody registers one here.
 */
export function agentPlugins({
  baseUrl,
  onAgentApproved,
  fetchAgentMetadata = fetchClientMetadataResource,
}: AgentPluginOptions) {
  return [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: SIGN_IN_PATH,
      consentPage: APPROVE_AGENT_PATH,
      resource: mcpAddress(baseUrl),
      scopes: [AgentScope.Read, AgentScope.Write, STAY_SIGNED_IN_SCOPE],
      grantTypes: ['authorization_code', 'refresh_token'],
    }),
    cimd({
      fetchClientMetadataResource: fetchAgentMetadata,
      metadataProfile: 'mcp-2026-07-28',
    }),
    askEachTime(),
    agentLookup(),
    approvalNews(onAgentApproved),
    problemPage(baseUrl),
  ]
}
