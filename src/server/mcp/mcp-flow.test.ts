// @vitest-environment node
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { addressWithRequest, requestIn } from '@/features/agents/agent-request'

import { BetterAuthGateway } from '../auth/better-auth-gateway.ts'
import type { Actor } from '../domain/actor.ts'
import { MemoryRateLimiter } from '../limits/memory-rate-limiter.ts'
import { RequestMetrics } from '../metrics/request-metrics.ts'
import { cookiesOf, pkcePair } from '../testing/sign-in-flow.ts'
import { createTestApp } from '../testing/test-app.ts'
import type { TestApp } from '../testing/test-app.ts'
import { createMcpEndpoint } from './mcp-endpoint.ts'
import type { McpEndpoint } from './mcp-endpoint.ts'

const SITE = 'http://localhost:3000'
const MCP = `${SITE}/mcp`
const AGENT = 'https://agent.example/client.json'
const CALLBACK = 'https://agent.example/callback'
const ADDRESS = '10.0.0.1'

const goesOnSchema = z.object({ redirect: z.literal(true), url: z.string() })
const tokensSchema = z.object({ access_token: z.string() })

let test: TestApp
let auth: BetterAuthGateway
let mcp: McpEndpoint

beforeEach(async () => {
  test = await createTestApp()
  const { app, logger } = test
  auth = new BetterAuthGateway({
    logger,
    database: app.config.database,
    secret: 's'.repeat(32),
    baseUrl: SITE,
    trustedOrigins: [SITE],
    email: null,
    onAgentApproved: async () => undefined,
    onSignedIn: async () => undefined,
    fetchAgentMetadata: async () =>
      Response.json({
        client_id: AGENT,
        client_name: 'Helper',
        redirect_uris: [CALLBACK],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
  })
  mcp = createMcpEndpoint({
    auth,
    logger,
    metrics: new RequestMetrics(),
    agents: app.agents,
    handlers: app.agentHandlers,
    rateLimiter: new MemoryRateLimiter(),
    siteUrl: SITE,
    questionKey: app.questionKey,
  })
})

afterEach(async () => {
  await mcp.close()
  await auth.close()
  await test.close()
})

function post(path: string, body: unknown, cookie = ''): Promise<Response> {
  return auth.handle(
    new Request(`${SITE}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: SITE, cookie },
      body: JSON.stringify(body),
    }),
  )
}

/** The page of ours an address leads to, and the agent's request in it. */
function pageAt(address: string | null): { path: string; request: string } {
  const { pathname, searchParams } = new URL(address ?? '', SITE)
  const request = requestIn(Object.fromEntries(searchParams))
  if (request === undefined) throw new Error(`No request in ${address}.`)
  return { path: pathname, request }
}

function asking(challenge: string): URLSearchParams {
  return new URLSearchParams({
    response_type: 'code',
    client_id: AGENT,
    redirect_uri: CALLBACK,
    scope: 'read write offline_access',
    state: '12345678901234567890',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: MCP,
  })
}

/** A new person signs up on the way, and approves the agent. */
async function connect(): Promise<{ token: string; cookie: string }> {
  const { verifier, challenge } = pkcePair()
  const asked = await auth.handle(
    new Request(`${SITE}/api/auth/oauth2/authorize?${asking(challenge)}`),
  )
  const signIn = pageAt(asked.headers.get('location'))
  expect(signIn.path).toBe('/sign-in')
  const signedUp = await post('/sign-up/email', {
    name: 'Cat',
    email: 'cat@example.com',
    password: 'correct horse battery',
    oauth_query: signIn.request,
  })
  const cookie = cookiesOf(signedUp)
  const approval = pageAt(goesOnSchema.parse(await signedUp.json()).url)
  expect(approval.path).toBe('/approve-agent')
  const answered = await post(
    '/oauth2/consent',
    { accept: true, oauth_query: approval.request },
    cookie,
  )
  const back = new URL(goesOnSchema.parse(await answered.json()).url)
  expect(back.searchParams.get('state')).toBe('12345678901234567890')
  const given = await auth.handle(
    new Request(`${SITE}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: AGENT,
        resource: MCP,
        grant_type: 'authorization_code',
        code: back.searchParams.get('code') ?? '',
        redirect_uri: CALLBACK,
        code_verifier: verifier,
      }),
    }),
  )
  const { access_token: token } = tokensSchema.parse(await given.json())
  return { token, cookie }
}

function clientWith(token: string): {
  client: Client
  transport: StreamableHTTPClientTransport
} {
  const client = new Client(
    { name: 'test', version: '1.0.0' },
    { versionNegotiation: { mode: 'auto' } },
  )
  const transport = new StreamableHTTPClientTransport(new URL(MCP), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: (url, init) => mcp.handle(new Request(url, init), ADDRESS),
  })
  return { client, transport }
}

async function personOf(cookie: string): Promise<Actor> {
  const actor = await auth.getActor(new Headers({ cookie }))
  if (actor === null) throw new Error('Nobody is signed in.')
  return actor
}

describe('an agent, from its first request to its last', () => {
  it('signs in as a person approves it, works as them, and is cut off when removed', async () => {
    const { token, cookie } = await connect()
    const cat = await personOf(cookie)
    const { client, transport } = clientWith(token)
    await client.connect(transport)

    await client.callTool({
      name: 'create_document',
      arguments: { name: 'Poster', canvas: { width: 40, height: 30 } },
    })
    const { items } = await test.app.documents.list(cat, {})
    expect(items.map(({ name }) => name)).toEqual(['Poster'])
    expect((await test.app.documents.list(test.ann, {})).items).toEqual([])

    const [agent, ...others] = await test.app.agents.list(cat)
    expect(others).toEqual([])
    expect(agent).toMatchObject({ name: 'Helper', access: 'full' })
    expect(agent?.lastUsedAt).not.toBeNull()
    await test.app.agents.remove(cat, agent?.id ?? '')
    await expect(
      client.callTool({ name: 'find_documents', arguments: {} }),
    ).rejects.toThrow()
    expect(JSON.stringify(test.logger.lines)).not.toContain(token)
  })

  it('can be approved by someone who signs in on the page it leads to', async () => {
    const account = {
      email: 'cat@example.com',
      password: 'correct horse battery',
    }
    await post('/sign-up/email', { name: 'Cat', ...account })
    const asked = await auth.handle(
      new Request(
        `${SITE}/api/auth/oauth2/authorize?${asking('a'.repeat(43))}`,
      ),
    )
    const { request } = pageAt(asked.headers.get('location'))
    const signedIn = await post('/sign-in/email', {
      ...account,
      callbackURL: addressWithRequest('/approve-agent', request),
      oauth_query: request,
    })
    const { url } = goesOnSchema.parse(await signedIn.json())
    expect(pageAt(url).path).toBe('/approve-agent')
  })

  it('is told where to sign in when it has no good token', async () => {
    const { token } = await connect()
    for (const wrong of ['', `${token}x`]) {
      const response = await mcp.handle(
        new Request(MCP, {
          method: 'POST',
          headers: { authorization: `Bearer ${wrong}` },
        }),
        ADDRESS,
      )
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toContain(
        `${SITE}/.well-known/oauth-protected-resource/mcp`,
      )
    }
  })
})
