// @vitest-environment node
import { memoryAdapter } from 'better-auth/adapters/memory'
import pg from 'pg'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { addressWithRequest } from '@/features/agents/agent-request'

import { connectionSettings } from '../database/connection.ts'
import type { AgentToken } from '../domain/agent.ts'
import { RecordingEmailSender } from '../email/email-sender.ts'
import type { EmailSender } from '../email/email-sender.ts'
import { MemoryLogger } from '../http/logger.ts'
import { createTestDatabase } from '../testing/test-database.ts'
import { cookiesOf, pkcePair } from '../testing/sign-in-flow.ts'
import { AgentSignIn } from './agent-sign-in.ts'
import { createAuthInstance } from './auth-instance.ts'
import type { AuthDatabase } from './auth-instance.ts'

const SITE = 'http://localhost:3000'
const MCP = `${SITE}/mcp`
const AGENT = 'https://agent.example/client.json'
const CALLBACK = 'https://agent.example/callback'
const PASSWORD = 'correct horse battery'
const MODELS = [
  'user',
  'session',
  'account',
  'verification',
  'jwks',
  'oauthClient',
  'oauthResource',
  'oauthClientResource',
  'oauthRefreshToken',
  'oauthAccessToken',
  'oauthConsent',
  'oauthClientAssertion',
]

const METADATA = {
  client_id: AGENT,
  client_name: 'Helper',
  client_uri: 'https://agent.example',
  redirect_uris: [CALLBACK],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
}

const continuesSchema = z.object({ redirect: z.literal(true), url: z.string() })
const tokensSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  scope: z.string(),
})

/** Where Better Auth keeps what it knows, in a test. */
type Kept = {
  database: AuthDatabase
  count(model: string): Promise<number>
  close(): Promise<void>
}

function inMemory(): Kept {
  const rows: Record<string, unknown[]> = {}
  for (const model of MODELS) rows[model] = []
  return {
    database: memoryAdapter(rows),
    count: async (model) => rows[model]?.length ?? 0,
    close: async () => {},
  }
}

/** With the tables the migrations make, so a column Better Auth misses fails here. */
async function inPostgres(): Promise<Kept> {
  const test = await createTestDatabase()
  const pool = new pg.Pool(connectionSettings(test.config))
  return {
    database: pool,
    count: async (model) => (await test.database(model).select('id')).length,
    async close() {
      await pool.end()
      await test.close()
    },
  }
}

let kept: Kept
let approved: Array<{ userId: string; address: string }>
let signedIn: string[]
let published: Record<string, unknown> | null
let auth: ReturnType<typeof createAuthInstance>
let agents: AgentSignIn

function start(database: Kept, email: EmailSender | null = null): void {
  kept = database
  approved = []
  signedIn = []
  published = METADATA
  auth = createAuthInstance(kept.database, {
    secret: 's'.repeat(32),
    baseUrl: SITE,
    trustedOrigins: [SITE],
    email,
    logger: new MemoryLogger(),
    onAgentApproved: async (userId, address) => {
      approved.push({ userId, address })
    },
    onSignedIn: async (userId) => {
      signedIn.push(userId)
    },
    fetchAgentMetadata: async () =>
      published === null
        ? new Response(null, { status: 404 })
        : Response.json(published),
  })
  agents = new AgentSignIn(auth, SITE)
}

function get(address: string, cookie = ''): Promise<Response> {
  const url = new URL(address, SITE)
  return auth.handler(new Request(url, { headers: { cookie } }))
}

function post(path: string, body: unknown, cookie = ''): Promise<Response> {
  return auth.handler(
    new Request(`${SITE}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: SITE, cookie },
      body: JSON.stringify(body),
    }),
  )
}

function exchange(fields: Record<string, string>): Promise<Response> {
  return auth.handler(
    new Request(`${SITE}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: AGENT, resource: MCP, ...fields }),
    }),
  )
}

async function signUp(): Promise<{ cookie: string; userId: string }> {
  const email = 'ann@example.com'
  const response = await post('/sign-up/email', {
    name: 'Ann',
    email,
    password: PASSWORD,
  })
  const { user } = z
    .object({ user: z.object({ id: z.string() }) })
    .parse(await response.json())
  return { cookie: cookiesOf(response), userId: user.id }
}

function requestAddress(
  challenge: string,
  scope: string,
  more: Record<string, string> = {},
): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: AGENT,
    redirect_uri: CALLBACK,
    scope,
    state: 'xyz',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: MCP,
    ...more,
  })
  return `/api/auth/oauth2/authorize?${query}`
}

/** Where a browser goes on to, which it does only for a redirect. */
function whereTo(response: Response): URL {
  expect(response.status).toBe(302)
  return new URL(response.headers.get('location') ?? '', SITE)
}

async function answer(
  page: URL,
  cookie: string,
  body: { accept: boolean; scope?: string },
): Promise<URL> {
  const response = await post(
    '/oauth2/consent',
    { ...body, oauth_query: page.search.slice(1) },
    cookie,
  )
  return new URL(continuesSchema.parse(await response.json()).url)
}

/** The whole way from asking to a token, as an agent and its person go it. */
async function approve(
  cookie: string,
  scope = 'read write offline_access',
  allowed?: string,
): Promise<z.infer<typeof tokensSchema>> {
  const { verifier, challenge } = pkcePair()
  const page = whereTo(await get(requestAddress(challenge, scope), cookie))
  expect(page.pathname).toBe('/approve-agent')
  const back = await answer(page, cookie, { accept: true, scope: allowed })
  const response = await exchange({
    grant_type: 'authorization_code',
    code: back.searchParams.get('code') ?? '',
    redirect_uri: CALLBACK,
    code_verifier: verifier,
  })
  expect(response.status).toBe(200)
  return tokensSchema.parse(await response.json())
}

const ask = (
  token: string | null,
  run: (agent: AgentToken) => Promise<Response | null> = async (agent) =>
    Response.json(agent),
): Promise<Response> =>
  agents.withAgent(
    new Request(MCP, {
      method: 'POST',
      headers: token === null ? {} : { authorization: `Bearer ${token}` },
    }),
    run,
  )

describe.each([
  ['memory', inMemory],
  ['postgres', inPostgres],
])('signing agents in, kept in %s', (_name, open) => {
  beforeEach(async () => {
    start(await open())
  })

  afterEach(async () => {
    await kept.close()
  })

  describe('what an agent reads before it asks', () => {
    it('says who gives out access to the MCP address, and what may be asked for', async () => {
      for (const address of [
        '/.well-known/oauth-protected-resource',
        '/.well-known/oauth-protected-resource/mcp',
      ]) {
        expect(await (await get(address)).json()).toMatchObject({
          resource: MCP,
          authorization_servers: [`${SITE}/api/auth`],
          scopes_supported: ['read', 'write'],
        })
      }
    })

    it('says how to ask: with PKCE, and an address the agent publishes, not by registering', async () => {
      const response = await get(
        '/.well-known/oauth-authorization-server/api/auth',
      )
      const metadata: unknown = await response.json()
      expect(metadata).toMatchObject({
        issuer: `${SITE}/api/auth`,
        code_challenge_methods_supported: ['S256'],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
        scopes_supported: ['read', 'write', 'offline_access'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
      })
      expect(metadata).not.toHaveProperty('registration_endpoint')
    })
  })

  describe('an agent with no token', () => {
    it.each([null, 'nope', `lemonify_${'a'.repeat(43)}`])(
      'is told where to ask for one: %s',
      async (token) => {
        const response = await ask(token)
        expect(response.status).toBe(401)
        const challenge = response.headers.get('www-authenticate')
        expect(challenge).toContain(
          `resource_metadata="${SITE}/.well-known/oauth-protected-resource/mcp"`,
        )
        expect(challenge).toContain('scope="read write"')
      },
    )
  })

  describe('approving an agent', () => {
    it('asks the person to sign in first, and goes on to the approval after', async () => {
      await signUp()
      const { challenge } = pkcePair()
      const page = whereTo(await get(requestAddress(challenge, 'read')))
      expect(page.pathname).toBe('/sign-in')
      const signedIn = await post('/sign-in/email', {
        email: 'ann@example.com',
        password: PASSWORD,
        oauth_query: page.search.slice(1),
      })
      const { url } = continuesSchema.parse(await signedIn.json())
      expect(new URL(url, SITE).pathname).toBe('/approve-agent')
    })

    it('goes on to the approval after a new account is made too', async () => {
      const { challenge } = pkcePair()
      const page = whereTo(await get(requestAddress(challenge, 'read')))
      const made = await post('/sign-up/email', {
        name: 'Ann',
        email: 'ann@example.com',
        password: PASSWORD,
        oauth_query: page.search.slice(1),
      })
      const { url } = continuesSchema.parse(await made.json())
      expect(new URL(url, SITE).pathname).toBe('/approve-agent')
    })

    it('tells the approval page what the agent calls itself, once somebody is signed in', async () => {
      const { cookie } = await signUp()
      const { challenge } = pkcePair()
      await get(requestAddress(challenge, 'read'), cookie)
      const address = `/api/auth/oauth2/public-client?client_id=${encodeURIComponent(AGENT)}`
      expect(await (await get(address, cookie)).json()).toMatchObject({
        client_name: 'Helper',
      })
      expect((await get(address)).status).toBe(401)
    })

    it('gives a token that says who, which agent and what for', async () => {
      const { cookie, userId } = await signUp()
      const { access_token, refresh_token } = await approve(cookie)
      expect(refresh_token).toBeDefined()
      const agent: unknown = await (await ask(access_token)).json()
      expect(agent).toEqual({
        userId,
        address: AGENT,
        scopes: ['read', 'write', 'offline_access'],
        issuedAt: expect.any(Number),
      })
      expect(approved).toEqual([{ userId, address: AGENT }])
      expect(signedIn).toEqual([userId])
      expect(await kept.count('oauthConsent')).toBe(1)
    })

    it('gives no more than the person allowed', async () => {
      const { cookie } = await signUp()
      const tokens = await approve(
        cookie,
        'read write offline_access',
        'read offline_access',
      )
      expect(tokens.scope).toBe('read offline_access')
    })

    it('goes back empty-handed when the person refuses', async () => {
      const { cookie } = await signUp()
      const { challenge } = pkcePair()
      const page = whereTo(await get(requestAddress(challenge, 'read'), cookie))
      const back = await answer(page, cookie, { accept: false })
      expect(back.origin + back.pathname).toBe(CALLBACK)
      expect(back.searchParams.get('error')).toBe('access_denied')
      expect(back.searchParams.get('code')).toBeNull()
      expect(approved).toEqual([])
      expect(await kept.count('oauthConsent')).toBe(0)
    })

    it('refuses an answer whose question was changed on the way', async () => {
      const { cookie } = await signUp()
      const { challenge } = pkcePair()
      const page = whereTo(await get(requestAddress(challenge, 'read'), cookie))
      page.searchParams.set('scope', 'read write')
      const response = await post(
        '/oauth2/consent',
        { accept: true, oauth_query: page.search.slice(1) },
        cookie,
      )
      expect(response.ok).toBe(false)
      expect(await kept.count('oauthConsent')).toBe(0)
    })

    it('goes straight back once approved, when only the agent can be there', async () => {
      const { cookie } = await signUp()
      await approve(cookie)
      const { challenge } = pkcePair()
      const back = whereTo(await get(requestAddress(challenge, 'read'), cookie))
      expect(back.origin + back.pathname).toBe(CALLBACK)
    })

    it.each([
      'http://localhost:4567/callback',
      'http://127.0.0.1:4567/callback',
    ])(
      'asks every time when the answer goes to the person’s own computer: %s',
      async (redirect_uri) => {
        published = { ...METADATA, redirect_uris: [CALLBACK, redirect_uri] }
        const { cookie } = await signUp()
        await approve(cookie)
        const { challenge } = pkcePair()
        const asks: Record<string, string>[] = [{}, { prompt: 'none' }]
        for (const more of asks) {
          const page = whereTo(
            await get(
              requestAddress(challenge, 'read', { redirect_uri, ...more }),
              cookie,
            ),
          )
          expect(page.pathname).toBe('/approve-agent')
          const back = await answer(page, cookie, { accept: true })
          expect(back.origin + back.pathname).toBe(redirect_uri)
          expect(back.searchParams.get('code')).not.toBeNull()
        }
      },
    )

    it('still asks after the person signs in on the way', async () => {
      const redirect_uri = 'http://localhost:4567/callback'
      published = { ...METADATA, redirect_uris: [CALLBACK, redirect_uri] }
      await approve((await signUp()).cookie)
      const { challenge } = pkcePair()
      const signIn = whereTo(
        await get(requestAddress(challenge, 'read', { redirect_uri })),
      )
      expect(signIn.pathname).toBe('/sign-in')
      const signedIn = await post('/sign-in/email', {
        email: 'ann@example.com',
        password: PASSWORD,
        oauth_query: signIn.search.slice(1),
      })
      const { url } = continuesSchema.parse(await signedIn.json())
      expect(new URL(url, SITE).pathname).toBe('/approve-agent')
    })

    it('sends the person to a page of ours when the agent is not who it says, never on to it', async () => {
      const { cookie } = await signUp()
      published = null
      const { challenge } = pkcePair()
      const page = whereTo(await get(requestAddress(challenge, 'read'), cookie))
      expect(page.origin + page.pathname).toBe(`${SITE}/agent-problem`)
    })

    it('sends a browser to that page too when the request makes no sense', async () => {
      const page = whereTo(await get('/api/auth/oauth2/authorize?scope=read'))
      expect(page.pathname).toBe('/agent-problem')
    })

    it('refuses a callback the agent did not publish', async () => {
      const { cookie } = await signUp()
      const { challenge } = pkcePair()
      const address = new URL(requestAddress(challenge, 'read'), SITE)
      address.searchParams.set('redirect_uri', 'https://evil.example/callback')
      const page = whereTo(await get(address.href, cookie))
      expect(page.pathname).toBe('/agent-problem')
    })
  })

  describe('staying signed in', () => {
    it('gives a new token for the one that lasts', async () => {
      const { cookie } = await signUp()
      const { refresh_token = '' } = await approve(cookie)
      const response = await exchange({
        grant_type: 'refresh_token',
        refresh_token,
      })
      const { access_token } = tokensSchema.parse(await response.json())
      expect((await ask(access_token)).status).toBe(200)
    })

    it('ends when the person removed the agent, whatever token it holds', async () => {
      const { cookie } = await signUp()
      const { access_token } = await approve(cookie)
      const response = await ask(access_token, async () => null)
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toContain(
        'error="invalid_token"',
      )
    })
  })

  describe('finding out who an agent is', () => {
    it('reads what it publishes', async () => {
      expect(await agents.findAgent(AGENT)).toEqual({ name: 'Helper' })
      expect(await kept.count('oauthClient')).toBe(1)
    })

    it('knows nobody at an address that says nothing', async () => {
      published = null
      expect(await agents.findAgent(AGENT)).toBeNull()
      published = {
        ...METADATA,
        client_id: 'https://other.example/client.json',
      }
      expect(await agents.findAgent('https://other.example/x.json')).toBeNull()
    })
  })

  it('asks nothing of a person who approved it before', async () => {
    const { cookie } = await signUp()
    await approve(cookie)
    const { challenge } = pkcePair()
    const back = whereTo(await get(requestAddress(challenge, 'read'), cookie))
    expect(back.origin + back.pathname).toBe(CALLBACK)
    expect(back.searchParams.get('code')).not.toBeNull()
  })
})

describe('a new person who has to confirm their email', () => {
  it('comes back from the email to the approval, signed in, and can answer it', async () => {
    const emails = new RecordingEmailSender()
    start(inMemory(), emails)
    const { challenge } = pkcePair()
    const asked = whereTo(await get(requestAddress(challenge, 'read')))
    const request = asked.search.slice(1)
    await post('/sign-up/email', {
      name: 'Ann',
      email: 'ann@example.com',
      password: PASSWORD,
      callbackURL: addressWithRequest('/approve-agent', request),
      oauth_query: request,
    })
    await expect.poll(() => emails.lastTo('ann@example.com')).toBeDefined()
    const { text } = emails.lastTo('ann@example.com') ?? { text: '' }
    const confirmed = await get(/: (http\S+)/.exec(text)?.[1] ?? '')
    const page = whereTo(confirmed)
    expect(page.pathname).toBe('/approve-agent')
    expect(page.searchParams.get('request')).toBe(request)
    const back = await answer(
      new URL(`${SITE}/approve-agent?${request}`),
      cookiesOf(confirmed),
      { accept: true },
    )
    expect(back.searchParams.get('code')).not.toBeNull()
  })
})

describe('what is turned off', () => {
  beforeEach(() => {
    start(inMemory())
  })

  it.each([
    ['POST', '/oauth2/register'],
    ['POST', '/oauth2/create-client'],
    ['GET', '/oauth2/get-clients'],
    ['GET', '/oauth2/get-consents'],
    ['POST', '/oauth2/update-consent'],
    ['POST', '/oauth2/delete-consent'],
    ['GET', '/oauth2/userinfo'],
    ['GET', '/oauth2/end-session'],
    ['POST', '/oauth2/continue'],
    ['GET', '/token'],
  ])('%s %s', async (method, path) => {
    const { cookie } = await signUp()
    const response =
      method === 'GET'
        ? await get(`/api/auth${path}`, cookie)
        : await post(path, {}, cookie)
    expect(response.status).toBe(404)
  })
})
