// @vitest-environment node
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client'
import sharp from 'sharp'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { AgentScope } from '@/features/agents/agent'
import { WorkerPool } from '@/features/ai/ai-tools'
import { KeyAccess } from '@/features/api-keys/api-key'

import type { Actor } from '../domain/actor.ts'
import { JobKind } from '../jobs/job-types.ts'
import type { AiToolList } from '../services/ai-tool-service.ts'
import { ApiHarness } from '../testing/api-harness.ts'
import { unused } from '../testing/unused.ts'
import { AGENT_TOOLS } from './agent-tools.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const HELPER = 'https://agent.example/client.json'
const SIZE = { width: 4, height: 3 }

const madeSchema = z.looseObject({ id: z.string() })

let harness: ApiHarness
let client: Client
let tried: Set<string>

/** A waiting job, as each kind of slow work starts with. */
async function queued() {
  const [job] = await harness.jobs.enqueue(ANN, [
    {
      kind: JobKind.Preview,
      payload: { kind: JobKind.Preview, documentId: 'doc', revision: 0 },
      pool: WorkerPool.Cpu,
      groupKey: 'doc',
      documentId: 'doc',
    },
  ])
  return harness.jobs.get(ANN, job?.id ?? '')
}

beforeEach(async () => {
  tried = new Set()
  const data = await sharp({
    create: { ...SIZE, channels: 3, background: 'red' },
  })
    .webp()
    .toBuffer()
  harness = await ApiHarness.start(new Set(), {
    aiTools: unused<AiToolList>('aiTools', { list: () => [] }),
    renders: { requestExport: queued, requestAiStep: queued },
    onnxMasks: { queue: queued },
    overviews: {
      sourceOverview: async () => ({ data, mediaType: 'image/webp', ...SIZE }),
    },
  })
  harness.users.add({
    id: 'ann',
    name: 'Ann',
    email: 'ann@example.com',
    createdAt: '2026-01-01T00:00:00.000Z',
  })
  await harness.agents.approve(ANN, { address: HELPER, access: KeyAccess.Full })
  harness.agent = {
    userId: 'ann',
    address: HELPER,
    scopes: [AgentScope.Read, AgentScope.Write],
    issuedAt: Math.floor(Date.now() / 1000) + 60,
  }
  client = new Client(
    { name: 'test', version: '1.0.0' },
    {
      versionNegotiation: { mode: 'auto' },
      capabilities: { elicitation: { form: {} } },
    },
  )
  client.setRequestHandler('elicitation/create', async () => ({
    action: 'accept',
    content: { delete: true },
  }))
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost:3000/mcp'), {
      fetch: (url, init) =>
        harness.mcp.handle(new Request(url, init), '10.0.0.1'),
    }),
  )
})

async function use(
  name: string,
  input: Record<string, unknown> = {},
): Promise<unknown> {
  tried.add(name)
  const { content, isError } = await client.callTool({ name, arguments: input })
  const [first] = content
  const text = first?.type === 'text' ? first.text : ''
  expect(isError, `${name}: ${text}`).not.toBe(true)
  return JSON.parse(text)
}

const made = async (
  name: string,
  input: Record<string, unknown>,
): Promise<string> => madeSchema.parse(await use(name, input)).id

describe('every tool', () => {
  it('does its work through the services, in the order an agent would use them', async () => {
    const file = Buffer.from('a picture').toString('base64')
    const imageId = await made('add_image', { fileName: 'cat.png', data: file })
    for (const search of ['', 'cat']) {
      expect(await use('find_images', { search })).toMatchObject({
        images: [{ id: imageId, fileName: 'cat.png' }],
      })
    }
    await use('look_at', { kind: 'image', id: imageId })

    const documentId = await made('create_document', { imageId })
    expect(await use('describe_edits', { names: ['add-step'] })).toHaveProperty(
      'schemas.add-step',
    )
    const document = { kind: 'document', id: documentId }
    const step = {
      kind: 'sharp',
      op: 'blur',
      options: { sigma: 2 },
      enabled: true,
    }
    const { newStepIds } = z
      .looseObject({ newStepIds: z.array(z.string()).length(1) })
      .parse(
        await use('edit', {
          ...document,
          changes: [{ type: 'add-step', step }],
        }),
      )
    const [stepId = ''] = newStepIds
    expect(
      await use('show_document', { id: documentId, stepId }),
    ).toMatchObject({ step: { id: stepId, op: 'blur' } })
    expect(await use('undo', document)).toMatchObject({ canRedo: true })
    expect(await use('redo', document)).toMatchObject({ canRedo: false })
    await use('rename', { ...document, name: 'Cat' })
    expect(await use('find_documents', { search: 'cat' })).toMatchObject({
      documents: [{ id: documentId, name: 'Cat' }],
    })

    await use('list_ai_tools')
    await use('find_luts')
    await use('run_ai_step', { documentId, stepId })
    await use('add_ai_mask', {
      tool: 'remove-background',
      documentId,
      stepId,
    })
    const jobId = await made('export_document', { documentId })
    expect(await use('check_job', { jobId })).toMatchObject({
      state: 'waiting',
    })
    expect(await use('cancel_job', { jobId })).toMatchObject({
      state: 'cancelled',
    })

    const workflowId = await made('create_workflow', { documentId })
    await use('edit', {
      kind: 'workflow',
      id: workflowId,
      changes: [{ type: 'set-inputs', sourceIds: [imageId] }],
    })
    expect(await use('show_workflow', { id: workflowId })).toMatchObject({
      imageIds: [imageId],
    })
    expect(await use('find_workflows')).toMatchObject({
      workflows: [{ id: workflowId }],
    })
    const runId = await made('run_workflow', { workflowId })
    expect(await use('find_runs', { workflowId })).toMatchObject({
      runs: [{ id: runId }],
    })
    await use('check_run', { runId })
    expect(await use('cancel_run', { runId })).toMatchObject({
      state: 'cancelled',
    })
    expect(
      await use('delete', { kind: 'document', ids: [documentId] }),
    ).toEqual({ deleted: [documentId], refused: [] })

    expect([...tried].sort()).toEqual(
      AGENT_TOOLS.map(({ name }) => name).sort(),
    )
  })
})
