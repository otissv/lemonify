// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { ModelChecksumError } from '@/lib/images/errors'
import {
  defaultOnnxModel,
  findOnnxModel,
  onnxModelManifest,
} from './onnx-catalogue.ts'
import type { OnnxModel } from './onnx-catalogue.ts'
import { installOnnxModel, onnxModelPath } from './onnx-models.ts'

function pinned(name: string, content: string) {
  const bytes = Buffer.from(content)
  return {
    name,
    url: `https://models.example/${name}`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.byteLength,
  }
}

describe('the ONNX model catalogue', () => {
  it('pins BiRefNet lite for Remove background with its licence file (decisions 1 and 6)', () => {
    const model = defaultOnnxModel(AiToolId.RemoveBackground)
    expect(model.name).toBe('birefnet-lite')
    expect(model.file.url).toContain(
      '/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/',
    )
    expect(model.file.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(model.licence.name).toBe('MIT')
    expect(model.licenceFile.name).toBe('LICENSE')
    expect(model.input).toEqual({
      name: 'input_image',
      width: 1024,
      height: 1024,
      mean: [0.485, 0.456, 0.406],
      std: [0.229, 0.224, 0.225],
    })
  })

  it('finds a model by name and refuses a model of another tool', () => {
    expect(findOnnxModel(AiToolId.RemoveBackground, 'birefnet-lite')).toBe(
      onnxModelManifest().models[0],
    )
    expect(findOnnxModel(AiToolId.RemoveBackground, 'nope')).toBeUndefined()
    expect(findOnnxModel(AiToolId.Upscale, 'birefnet-lite')).toBeUndefined()
  })
})

describe('installOnnxModel', () => {
  let root = ''
  const model: OnnxModel = {
    ...onnxModelManifest().models[0],
    directory: 'demo',
    file: pinned('model.onnx', 'weights'),
    licenceFile: pinned('LICENSE', 'MIT License'),
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'onnx-models-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('downloads the model and its licence file once, checked by SHA-256, and keeps them together', async () => {
    const asked: string[] = []
    const fetcher = async (url: string): Promise<Response> => {
      asked.push(url)
      return new Response(url.endsWith('LICENSE') ? 'MIT License' : 'weights')
    }
    const file = await installOnnxModel(root, model, fetcher)
    expect(file).toBe(onnxModelPath(root, model))
    expect(await readFile(file, 'utf8')).toBe('weights')
    expect(
      await readFile(path.join(path.dirname(file), 'LICENSE'), 'utf8'),
    ).toBe('MIT License')
    await installOnnxModel(root, model, fetcher)
    expect(asked).toHaveLength(2)
  })

  it('refuses a download whose fingerprint does not match', async () => {
    await expect(
      installOnnxModel(root, model, async () => new Response('tampered')),
    ).rejects.toThrow(ModelChecksumError)
  })
})
