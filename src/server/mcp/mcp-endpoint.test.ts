// @vitest-environment node
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client'
import type { ElicitResult } from '@modelcontextprotocol/client'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AgentScope } from '@/features/agents/agent'
import { KeyAccess } from '@/features/api-keys/api-key'

import type { Actor } from '../domain/actor.ts'
import { RATE_LIMITS, WORK_COSTS } from '../limits/rate-limits.ts'
import { ApiHarness } from '../testing/api-harness.ts'
import type { ApiStandIns } from '../testing/api-harness.ts'
import { AGENT_TOOLS } from './agent-tools.ts'
import { isForReading } from './agent-tool.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const HELPER = 'https://agent.example/client.json'
const ADDRESS = '10.0.0.1'
const URL_OF_MCP = 'http://localhost:3000/mcp'
const READING = [AgentScope.Read]
const EVERYTHING = [AgentScope.Read, AgentScope.Write]
const LATER_SECONDS = 60

let harness: ApiHarness
let clients: Client[]
/** Every request an agent sent, and what it was answered. */
let sent: Array<{ headers: Headers; body: string; response: Response }>

async function start(standIns: ApiStandIns = {}): Promise<void> {
  harness = await ApiHarness.start(new Set(), standIns)
  for (const { userId, name } of [ANN, BOB]) {
    harness.users.add({
      id: userId,
      name,
      email: `${userId}@example.com`,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
  }
}

/** Ann approves the agent, which then has a token for `access`. */
async function approve(
  access: KeyAccess = KeyAccess.Full,
  actor = ANN,
): Promise<string> {
  const { id } = await harness.agents.approve(actor, {
    address: HELPER,
    access,
  })
  harness.agent = {
    userId: actor.userId,
    address: HELPER,
    scopes: access === KeyAccess.Full ? EVERYTHING : READING,
    issuedAt: Math.floor(Date.now() / 1000) + LATER_SECONDS,
  }
  return id
}

function ask(body: unknown, init: RequestInit = {}): Promise<Response> {
  return harness.mcp.handle(
    new Request(URL_OF_MCP, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(body),
      ...init,
    }),
    ADDRESS,
  )
}

/** An agent's app; with `answer` it can put a question to its person. */
async function connect(
  answer?: (message: string) => ElicitResult,
): Promise<Client> {
  const client = new Client(
    { name: 'test', version: '1.0.0' },
    {
      versionNegotiation: { mode: 'auto' },
      ...(answer === undefined
        ? {}
        : { capabilities: { elicitation: { form: {} } } }),
    },
  )
  if (answer !== undefined) {
    client.setRequestHandler('elicitation/create', async ({ params }) =>
      answer(params.message),
    )
  }
  const transport = new StreamableHTTPClientTransport(new URL(URL_OF_MCP), {
    fetch: async (url, init) => {
      const request = new Request(url, init)
      const body = await request.clone().text()
      const response = await harness.mcp.handle(request, ADDRESS)
      sent.push({ headers: request.headers, body, response: response.clone() })
      return response
    },
  })
  await client.connect(transport)
  clients.push(client)
  return client
}

type Answer = Awaited<ReturnType<Client['callTool']>>

function textOf({ content }: Answer): string {
  const [first] = content
  return first?.type === 'text' ? first.text : ''
}

async function use(
  client: Client,
  name: string,
  input: Record<string, unknown> = {},
): Promise<unknown> {
  const answer = await client.callTool({ name, arguments: input })
  expect(answer.isError, textOf(answer)).not.toBe(true)
  return JSON.parse(textOf(answer))
}

async function refusalOf(
  client: Client,
  name: string,
  input: Record<string, unknown> = {},
): Promise<string> {
  const answer = await client.callTool({ name, arguments: input })
  expect(answer.isError).toBe(true)
  return textOf(answer)
}

/** A document of Ann's with nothing on it. */
async function newDocument(client: Client, name = 'Poster'): Promise<string> {
  const made = await use(client, 'create_document', {
    name,
    canvas: { width: 40, height: 30 },
  })
  return String((made as { id: string }).id)
}

const names = async (client: Client): Promise<unknown> => {
  const found = await use(client, 'find_documents')
  const { documents } = found as { documents: Array<{ name: string }> }
  return documents.map(({ name }) => name)
}

beforeEach(async () => {
  clients = []
  sent = []
  await start()
})

afterEach(async () => {
  for (const client of clients) await client.close()
  await harness.mcp.close()
})

describe('who may use the tools', () => {
  it('is nobody without a good token', async () => {
    const response = await ask({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect(response.status).toBe(401)
  })

  it('ends for an agent at once when it is removed, though its token is still good', async () => {
    const id = await approve()
    const client = await connect()
    expect(await names(client)).toEqual([])
    await harness.agents.remove(ANN, id)
    await expect(use(client, 'find_documents')).rejects.toThrow()
    expect(sent.at(-1)?.response.status).toBe(401)
  })

  it('is only for the things of the person who approved it', async () => {
    await approve()
    await newDocument(await connect(), 'Ann’s')
    await approve(KeyAccess.Full, BOB)
    expect(await names(await connect())).toEqual([])
  })

  it('does not include changing anything when the agent may only read', async () => {
    await approve(KeyAccess.Read)
    const client = await connect()
    expect(await names(client)).toEqual([])
    await expect(newDocument(client)).rejects.toThrow()
    const refused = sent.at(-1)?.response
    expect(refused?.status).toBe(403)
    const challenge = refused?.headers.get('WWW-Authenticate')
    expect(challenge).toContain('insufficient_scope')
    expect(challenge).toContain('scope="read write"')
    expect(challenge).toContain('/.well-known/oauth-protected-resource/mcp')
    expect(await names(client)).toEqual([])
  })
})

describe('the endpoint', () => {
  it('takes POST only, and says so', async () => {
    await approve()
    for (const method of ['GET', 'DELETE']) {
      const response = await harness.mcp.handle(
        new Request(URL_OF_MCP, { method }),
        ADDRESS,
      )
      expect(response.status).toBe(405)
      expect(response.headers.get('Allow')).toBe('POST')
    }
  })

  it('gives each answer a request id and what is left of the limits', async () => {
    await approve()
    await connect()
    const { headers } = sent[0]?.response ?? new Response()
    expect(headers.get('X-Request-Id')).toMatch(/^[\w-]{36}$/)
    expect(headers.get('RateLimit')).toContain('"default"')
  })

  it('answers a body that is not JSON as a bad request', async () => {
    await approve()
    const response = await ask(null, { body: '{' })
    expect(response.status).toBe(400)
  })

  it('serves an app of an older revision of the protocol', async () => {
    await approve()
    const response = await ask({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'old', version: '1.0.0' },
      },
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('"serverInfo"')
    expect(response.headers.get('Mcp-Session-Id')).toBeNull()
  })

  it('holds an address to a limit before its token is looked at', async () => {
    for (let n = 0; n < RATE_LIMITS.default.burst; n += 1) {
      await harness.rateLimiter.take(`address:${ADDRESS}`, [
        { kind: 'default' },
      ])
    }
    const response = await ask({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('1')
    expect(await response.json()).toMatchObject({
      jsonrpc: '2.0',
      error: { message: expect.stringContaining('Too many requests') },
    })
  })
})

describe('the tools', () => {
  it('each say what they do, what they take, and whether they change or delete', async () => {
    await approve()
    const { tools } = await (await connect()).listTools()
    expect(tools.map(({ name }) => name)).toEqual(
      AGENT_TOOLS.map(({ name }) => name),
    )
    for (const { name, description, annotations, inputSchema } of tools) {
      const tool = AGENT_TOOLS.find((each) => each.name === name)
      if (tool === undefined) throw new Error(`${name} is not known.`)
      expect(description?.length, name).toBeGreaterThan(30)
      expect(inputSchema.type).toBe('object')
      expect(annotations?.readOnlyHint, name).toBe(isForReading(tool))
      expect(annotations?.destructiveHint, name).toBe(name === 'delete')
    }
  })

  it('make a document, edit it and undo the edit', async () => {
    await approve()
    const client = await connect()
    const id = await newDocument(client)
    const edited = await use(client, 'edit', {
      kind: 'document',
      id,
      changes: [
        {
          type: 'add-step',
          step: {
            kind: 'sharp',
            op: 'blur',
            options: { sigma: 2 },
            enabled: true,
          },
        },
      ],
    })
    expect(edited).toMatchObject({ made: 1, canUndo: true })
    const shown = await use(client, 'show_document', { id })
    expect(JSON.stringify(shown)).toContain('"blur"')
    await use(client, 'undo', { kind: 'document', id })
    const after = await use(client, 'show_document', { id })
    expect(JSON.stringify(after)).not.toContain('"blur"')
  })

  it('show a picture as a picture', async () => {
    const data = await sharp({
      create: { width: 4, height: 3, channels: 3, background: 'red' },
    })
      .webp()
      .toBuffer()
    await harness.mcp.close()
    await start({
      overviews: {
        sourceOverview: async () => ({
          data,
          mediaType: 'image/webp',
          width: 4,
          height: 3,
        }),
      },
    })
    await approve(KeyAccess.Read)
    await harness.addImage('cat')
    const { content } = await (await connect()).callTool({
      name: 'look_at',
      arguments: { kind: 'image', id: 'cat' },
    })
    expect(content).toContainEqual({
      type: 'image',
      mimeType: 'image/webp',
      data: data.toString('base64'),
    })
  })

  it('say why they refused, in words written for people', async () => {
    await approve()
    const client = await connect()
    expect(await refusalOf(client, 'show_document', { id: 'none' })).toMatch(
      /not found|no document|does not exist/i,
    )
  })

  it('name the values that were wrong, so the agent can put them right', async () => {
    await approve()
    const client = await connect()
    const id = await newDocument(client)
    const message = await refusalOf(client, 'edit', {
      kind: 'document',
      id,
      changes: [{ type: 'rename-step', stepId: 3 }],
    })
    expect(message).toContain('change.stepId: ')
  })

  it('say nothing of what broke inside, which goes to the log', async () => {
    await approve()
    const client = await connect()
    vi.spyOn(harness.sources, 'listPage').mockRejectedValue(
      new Error('select * from secrets'),
    )
    const message = await refusalOf(client, 'find_images')
    expect(message).toBe('Something went wrong. Try again.')
    expect(JSON.stringify(harness.logger.lines)).toContain('secrets')
  })

  it('are named as what many things were deleted through', async () => {
    const id = await approve()
    const client = await connect(() => ({
      action: 'accept',
      content: { delete: true },
    }))
    const ids = [await newDocument(client), await newDocument(client, 'Two')]
    await use(client, 'delete', { kind: 'document', ids })
    const { items } = await harness.activity.list(ANN)
    expect(items[0]).toMatchObject({
      event: { action: 'deleted', kind: 'document', count: 2, ids },
      through: 'agent',
      by: { id, name: 'Helper' },
      requestId: sent.at(-1)?.response.headers.get('X-Request-Id'),
    })
  })

  it('count in the metrics by how each use ended', async () => {
    await approve()
    const client = await connect()
    await names(client)
    await refusalOf(client, 'show_document', { id: 'missing' })
    vi.spyOn(harness.sources, 'listPage').mockRejectedValue(new Error('broken'))
    await refusalOf(client, 'find_images')
    const counted = harness.metrics.lately(60_000)
    expect(counted.filter(({ name }) => name.startsWith('tool'))).toEqual([
      { name: 'tool find_documents', requests: 1, errors: 0, slow: 0 },
      { name: 'tool show_document', requests: 1, errors: 0, slow: 0 },
      { name: 'tool find_images', requests: 1, errors: 1, slow: 0 },
    ])
    expect(counted.map(({ name }) => name)).toContain('POST /mcp')
  })

  it('leave a line in the log for each use, with no token in it', async () => {
    const id = await approve()
    await names(await connect())
    const line = harness.logger.lines.find(({ message }) => message === 'mcp')
    expect(line).toMatchObject({
      fields: { tool: 'find_documents', agentId: id, ms: expect.any(Number) },
    })
  })
})

describe('the limits of an agent', () => {
  const used = (): number => sent.length

  /** Uses the agent's work limit up until `left` of it remains. */
  async function leave(id: string, left: number): Promise<void> {
    const take = (cost: number) =>
      harness.rateLimiter.take(`agent:${id}`, [{ kind: 'work', cost }])
    const { standings } = await take(0)
    await take((standings[0]?.remaining ?? 0) - left)
  }

  it('are its own, so a busy agent never holds its person back', async () => {
    const id = await approve()
    const client = await connect()
    await harness.rateLimiter.take(`agent:${id}`, [
      { kind: 'default', cost: RATE_LIMITS.default.burst - used() },
    ])
    await expect(use(client, 'find_documents')).rejects.toThrow()
    expect(sent.at(-1)?.response.status).toBe(429)
    expect((await harness.send('GET', '/documents')).status).toBe(200)
  })

  it('count each use of a tool, though an older app sends many in one request', async () => {
    const id = await approve()
    await leave(id, 2)
    const uses = [1, 2, 3].map((n) => ({
      jsonrpc: '2.0',
      id: n,
      method: 'tools/call',
      params: { name: 'find_documents', arguments: {} },
    }))
    const answers = await (await ask(uses)).text()
    expect(answers.split('Too many requests')).toHaveLength(2)
  })

  it('take what a deletion costs once, when the person agreed', async () => {
    const id = await approve()
    const client = await connect(() => ({
      action: 'accept',
      content: { delete: true },
    }))
    const documentId = await newDocument(client)
    const left = async (): Promise<number> => {
      const { standings } = await harness.rateLimiter.take(`agent:${id}`, [
        { kind: 'work', cost: 0 },
      ])
      return standings[0]?.remaining ?? 0
    }
    const before = await left()
    await use(client, 'delete', { kind: 'document', ids: [documentId] })
    const asking = WORK_COSTS.default
    const deleting = WORK_COSTS.default + 1
    expect(before - (await left())).toBe(asking + deleting)
  })

  it('count what a tool causes, and refuse it in words', async () => {
    const id = await approve()
    const client = await connect()
    await leave(id, WORK_COSTS.default + WORK_COSTS.ai - 1)
    const message = await refusalOf(client, 'run_ai_step', {
      documentId: 'a',
      stepId: 'b',
    })
    expect(message).toContain('Too many requests')
  })
})

describe('deleting', () => {
  const yes = (): ElicitResult => ({
    action: 'accept',
    content: { delete: true },
  })

  it('asks the person first, by name, and deletes once they agree', async () => {
    await approve()
    const asked: string[] = []
    const client = await connect((message) => {
      asked.push(message)
      return yes()
    })
    const id = await newDocument(client)
    await use(client, 'delete', { kind: 'document', ids: [id] })
    expect(asked).toEqual(['Delete this document for good? “Poster”'])
    expect(await names(client)).toEqual([])
  })

  it.each<[string, ElicitResult]>([
    ['refuse', { action: 'decline' }],
    ['close the question', { action: 'cancel' }],
    ['leave it unticked', { action: 'accept', content: { delete: false } }],
  ])('deletes nothing when they %s', async (_what, answer) => {
    await approve()
    const client = await connect(() => answer)
    const id = await newDocument(client)
    const message = await refusalOf(client, 'delete', {
      kind: 'document',
      ids: [id],
    })
    expect(message).toContain('nothing was deleted')
    expect(await names(client)).toEqual(['Poster'])
  })

  it('deletes nothing for an app of an older revision, which cannot ask', async () => {
    await approve()
    const client = await connect()
    const id = await newDocument(client)
    const response = await ask({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'delete', arguments: { kind: 'document', ids: [id] } },
    })
    expect(await response.text()).toContain('Nothing was deleted')
    expect(await names(client)).toEqual(['Poster'])
  })

  it('deletes nothing when the agent cannot ask', async () => {
    await approve()
    const client = await connect()
    const id = await newDocument(client)
    const message = await refusalOf(client, 'delete', {
      kind: 'document',
      ids: [id],
    })
    expect(message).toContain('website')
    expect(await names(client)).toEqual(['Poster'])
  })

  /** The request that carried the person's yes, to send again changed. */
  async function agreed(): Promise<{
    client: Client
    body: { params: Record<string, unknown> }
    headers: Headers
  }> {
    const client = await connect(yes)
    const id = await newDocument(client, 'First')
    await use(client, 'delete', { kind: 'document', ids: [id] })
    const last = sent.at(-1)
    if (last === undefined) throw new Error('Nothing was sent.')
    return { client, body: JSON.parse(last.body), headers: last.headers }
  }

  it('does not take a yes for one thing as a yes for another', async () => {
    await approve()
    const { client, body, headers } = await agreed()
    const other = await newDocument(client, 'Second')
    body.params.arguments = { kind: 'document', ids: [other] }
    const response = await ask(body, { headers })
    expect(await response.text()).toContain('another question')
    expect(await names(client)).toEqual(['Second'])
  })

  it('does not take a yes nobody was asked for', async () => {
    await approve()
    const { client, body, headers } = await agreed()
    const other = await newDocument(client, 'Second')
    body.params.arguments = { kind: 'document', ids: [other] }
    for (const requestState of ['forged', undefined]) {
      body.params.requestState = requestState
      await ask(body, { headers })
      expect(await names(client)).toEqual(['Second'])
    }
  })

  it('does not take the yes one person gave as another’s', async () => {
    await approve()
    const { body, headers } = await agreed()
    await approve(KeyAccess.Full, BOB)
    const response = await ask(body, { headers })
    expect(response.status === 200 ? await response.text() : 'refused').toMatch(
      /refused|error/i,
    )
  })
})
