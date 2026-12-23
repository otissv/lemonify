// @vitest-environment node
import { readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'
import { AiToolId } from '@/features/ai/ai-tools'
import { ExportFormat } from '@/features/export/export-settings'
import { defaultInpaintModel } from '@/lib/ai/inpaint-catalogue'

import {
  AiToolRegistry,
  clickSelectEntry,
  upscaleEntry,
} from '../ai/ai-tool-registry.ts'
import { OnnxModelService } from '../services/onnx-model-service.ts'
import { ApiHarness, REALTIME_URL } from '../testing/api-harness.ts'
import { FakeAiEngine } from '../testing/fakes.ts'

const answered = new Set<string>()
const folders: string[] = []
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
})

afterAll(async () => {
  for (const folder of folders) await rm(folder, { recursive: true })
  expect(
    harness.api.untried(
      apiContract.aiModels,
      apiContract.aiTools,
      apiContract.apiDocument,
      apiContract.credits,
      apiContract.exportFormats,
      apiContract.realtime,
    ),
  ).toEqual([])
})

async function read(address: string): Promise<unknown> {
  const response = await harness.send('GET', address)
  expect(response.status).toBe(200)
  return response.json()
}

describe('the description of the API', () => {
  it('is the OpenAPI document with the guide in it, for anyone', async () => {
    harness.actor = null
    const document = await read('/openapi.json')
    expect(document).toEqual(
      JSON.parse(readFileSync('docs/api/openapi.v1.json', 'utf8')),
    )
    expect(document).toMatchObject({
      info: { description: expect.stringContaining('## Signing in') },
    })
  })
})

describe('the AI tools', () => {
  it('come with the models of those that add a step, and only what choosing one needs', async () => {
    const engine = new FakeAiEngine()
    const model = {
      name: 'siax',
      category: 'upscale' as const,
      description: 'Siax',
      scales: [4],
      noise: null,
    }
    engine.catalogueOf = {
      tool: AiToolId.Upscale,
      defaultModel: 'siax',
      models: [{ ...model, files: ['secret'] } as typeof model],
    }
    harness = await ApiHarness.start(answered, {
      aiTools: new AiToolRegistry([
        upscaleEntry(engine),
        clickSelectEntry(engine),
      ]),
    })
    expect(await read('/ai-tools')).toEqual([
      {
        tool: expect.objectContaining({ id: 'upscale', label: 'Upscale' }),
        catalogue: { tool: 'upscale', defaultModel: 'siax', models: [model] },
      },
      {
        tool: expect.objectContaining({ id: 'click-select' }),
        catalogue: null,
      },
    ])
  })
})

describe('the file of an AI model', () => {
  it('is sent as the server keeps it, and only when a browser runs it', async () => {
    const modelsRoot = await mkdtemp(path.join(tmpdir(), 'ai-models-api-'))
    folders.push(modelsRoot)
    const model = defaultInpaintModel(AiToolId.ObjectRemoval)
    harness = await ApiHarness.start(answered, {
      onnxModels: new OnnxModelService({
        modelsRoot,
        installInpaint: async () => {
          const kept = path.join(modelsRoot, 'model')
          await writeFile(kept, 'lama')
          return kept
        },
      }),
    })
    const at = (file: string): string =>
      `/ai-models/${encodeURIComponent(model.name)}/${encodeURIComponent(file)}`
    const response = await harness.send('GET', at(model.file.name))
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('immutable')
    expect(await response.text()).toBe('lama')
    const refused = await harness.send('GET', at('../secret'))
    expect(refused.status).toBe(404)
    expect(await refused.json()).toMatchObject({ code: 'not_found' })
  })
})

describe('what is the same for everyone', () => {
  it('is the credits the licences ask for', async () => {
    expect(await read('/credits')).toContainEqual(
      expect.objectContaining({ licence: 'CC BY 4.0' }),
    )
  })

  it('is the formats the server can write', async () => {
    const formats = [ExportFormat.Original, ExportFormat.Webp]
    harness = await ApiHarness.start(answered, {
      renders: { exportFormats: async () => formats },
    })
    expect(await read('/export-formats')).toEqual(formats)
  })

  it('is where live updates are heard', async () => {
    expect(await read('/realtime')).toEqual({ url: REALTIME_URL })
  })
})
