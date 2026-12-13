// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { ModelChecksumError } from '@/lib/images/errors'
import {
  OnnxRunsOn,
  defaultOnnxModel,
  findOnnxModel,
  onnxModelManifest,
  onnxModelsFor,
} from './onnx-catalogue.ts'
import type { MatteModel, OnnxModel } from './onnx-catalogue.ts'
import { faceRestoreModelManifest } from './face-restore-catalogue.ts'
import { installOnnxModel, onnxModelPath } from './onnx-models.ts'

function matteOf(model: OnnxModel): MatteModel {
  if (model.kind !== 'matte')
    throw new Error(`${model.name} is not a matte model.`)
  return model
}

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
  it('pins BiRefNet lite for Remove background on the server, with its licence file (decisions 1 and 6)', () => {
    const model = defaultOnnxModel(AiToolId.RemoveBackground, OnnxRunsOn.Server)
    expect(model.name).toBe('birefnet-lite')
    expect(model.file.url).toContain(
      '/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/',
    )
    expect(model.file.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(model.licence.name).toBe('MIT')
    expect(model.licenceFile.name).toBe('LICENSE')
    expect(model.input).toEqual({
      name: 'input_image',
      size: { fit: 'stretch', width: 1024, height: 1024 },
      mean: [0.485, 0.456, 0.406],
      std: [0.229, 0.224, 0.225],
    })
  })

  it('pins ISNet general-use for Remove background in the browser, which runs it fully on WebGPU (decision 11)', () => {
    const model = defaultOnnxModel(
      AiToolId.RemoveBackground,
      OnnxRunsOn.Browser,
    )
    expect(model.name).toBe('isnet-general-use')
    expect(model.file).toEqual({
      name: 'isnet-general-use.onnx',
      url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx',
      sha256:
        '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a',
      bytes: 178648008,
    })
    expect(model.licence.name).toBe('Apache-2.0')
    expect(model.licenceFile.url).toContain(
      '/b6764e20381f6f42a70f83fa3324181529ed1403/',
    )
    expect(model.input).toEqual({
      name: 'input_image',
      size: { fit: 'stretch', width: 1024, height: 1024 },
      mean: [0.5, 0.5, 0.5],
      std: [1, 1, 1],
    })
    expect(matteOf(model).output).toEqual({
      name: 'output_image',
      activation: 'none',
    })
  })

  it('pins Sky-Segmentation for Sky selection, the same file on the server and in the browser, at 320 × 320 (decisions 31, 32 and 34)', () => {
    const server = defaultOnnxModel(AiToolId.SkySelection, OnnxRunsOn.Server)
    expect(defaultOnnxModel(AiToolId.SkySelection, OnnxRunsOn.Browser)).toBe(
      server,
    )
    expect(server.name).toBe('sky-segmentation')
    expect(server.file).toEqual({
      name: 'skyseg.onnx',
      url: 'https://huggingface.co/JianyuanWang/skyseg/resolve/3ba8c6df1d9ba9ff26f637c7ba9568ac11a9aa7f/skyseg.onnx',
      sha256:
        'ab9c34c64c3d821220a2886a4a06da4642ffa14d5b30e8d5339056a089aa1d39',
      bytes: 175997079,
    })
    expect(server.licence.name).toBe('MIT')
    expect(server.licenceFile.url).toContain(
      '/1f7811b32b64ddc957269defff84bc87a3f0b74f/',
    )
    expect(server.input).toEqual({
      name: 'input.1',
      size: { fit: 'stretch', width: 320, height: 320 },
      mean: [0.485, 0.456, 0.406],
      std: [0.229, 0.224, 0.225],
    })
    expect(matteOf(server).output).toEqual({ name: '1959', activation: 'none' })
  })

  it('pins BiRefNet portrait in fp16 for Person selection, on the server only, at 1024 × 1024 (decisions 46 and 48)', () => {
    const server = defaultOnnxModel(AiToolId.PersonSelection, OnnxRunsOn.Server)
    expect(server.runsOn).toEqual([OnnxRunsOn.Server])
    expect(onnxModelsFor(AiToolId.PersonSelection, OnnxRunsOn.Browser)).toEqual(
      [],
    )
    expect(server.name).toBe('birefnet-portrait')
    expect(server.file).toEqual({
      name: 'model_fp16.onnx',
      url: 'https://huggingface.co/onnx-community/BiRefNet-portrait-ONNX/resolve/dd7167f6a8b54ff7efc29a4c988938d79866464f/onnx/model_fp16.onnx',
      sha256:
        '4c05930c0b6f1418d02eb1de81c46fe37638ba54f5a93adeb5c674521db10110',
      bytes: 489666272,
    })
    expect(server.licence.name).toBe('MIT')
    expect(server.licenceFile.sha256).toBe(
      '92a7089e0915fc32bc40067560b398f1e6a7a5958abd7d04eda393629a5acefb',
    )
    expect(server.input).toEqual({
      name: 'input_image',
      size: { fit: 'stretch', width: 1024, height: 1024 },
      mean: [0.485, 0.456, 0.406],
      std: [0.229, 0.224, 0.225],
    })
    expect(matteOf(server).output).toEqual({
      name: 'output_image',
      activation: 'sigmoid',
    })
  })

  it('pins Depth Anything V2 Small in fp16 for Depth map, the same file on the server and in the browser (decisions 21 and 22)', () => {
    const server = defaultOnnxModel(AiToolId.DepthMap, OnnxRunsOn.Server)
    expect(defaultOnnxModel(AiToolId.DepthMap, OnnxRunsOn.Browser)).toBe(server)
    expect(server.name).toBe('depth-anything-v2-small')
    expect(server.file).toEqual({
      name: 'model_fp16.onnx',
      url: 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_fp16.onnx',
      sha256:
        '2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04',
      bytes: 49642442,
    })
    expect(server.licence.name).toBe('Apache-2.0')
    expect(server.licenceFile.url).toContain(
      '/00bd582c62e7ba8feb559f57b4a3c051bb6690b5/',
    )
    expect(server.licenceFile.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(server.input).toEqual({
      name: 'pixel_values',
      size: { fit: 'long-side', longSide: 518, multiple: 14 },
      mean: [0.485, 0.456, 0.406],
      std: [0.229, 0.224, 0.225],
    })
    expect(matteOf(server).output).toEqual({
      name: 'predicted_depth',
      activation: 'normalise',
    })
  })

  it('pins YuNet for Face selection, the file Face restoration finds faces with, on the server and in the browser, at 640 × 640 (decisions 50 and 54)', () => {
    const server = defaultOnnxModel(AiToolId.FaceSelection, OnnxRunsOn.Server)
    expect(defaultOnnxModel(AiToolId.FaceSelection, OnnxRunsOn.Browser)).toBe(
      server,
    )
    const detector = faceRestoreModelManifest().models[0]?.detector
    expect(server.kind).toBe('faces')
    expect(server.name).toBe('yunet')
    expect(server.file).toEqual(detector?.file)
    expect(server.licenceFile.sha256).toBe(detector?.licenceFile.sha256)
    expect(server.licence).toEqual({ ...detector?.licence })
    expect(server.licence.name).toBe('MIT')
    expect(server.input).toEqual({ name: 'input', size: 640 })
  })

  it('pins U²-Net for Smart crop on the server and in the browser, at 320 × 320, its saliency normalised to 0-1 (decisions 55 and 58)', () => {
    const server = defaultOnnxModel(AiToolId.Saliency, OnnxRunsOn.Server)
    expect(defaultOnnxModel(AiToolId.Saliency, OnnxRunsOn.Browser)).toBe(server)
    expect(server.kind).toBe('matte')
    expect(server.name).toBe('u2net')
    expect(server.file.sha256).toBe(
      '8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491',
    )
    expect(server.file.bytes).toBe(175997641)
    expect(server.licence.name).toBe('Apache-2.0')
    expect(server.licenceFile.url).toContain('xuebinqin/U-2-Net/89d9a2e')
    if (server.kind !== 'matte') return
    expect(server.input.size).toEqual({
      fit: 'stretch',
      width: 320,
      height: 320,
    })
    expect(server.output).toEqual({ name: '1959', activation: 'normalise' })
  })

  it('finds a model by name where it runs, and refuses one of another tool or place', () => {
    const server = OnnxRunsOn.Server
    expect(
      findOnnxModel(AiToolId.RemoveBackground, 'birefnet-lite', server),
    ).toBe(defaultOnnxModel(AiToolId.RemoveBackground, server))
    expect(
      findOnnxModel(AiToolId.RemoveBackground, 'isnet-general-use', server),
    ).toBeUndefined()
    expect(
      findOnnxModel(
        AiToolId.RemoveBackground,
        'birefnet-lite',
        OnnxRunsOn.Browser,
      ),
    ).toBeUndefined()
    expect(
      findOnnxModel(AiToolId.RemoveBackground, 'nope', server),
    ).toBeUndefined()
    expect(
      findOnnxModel(AiToolId.Upscale, 'birefnet-lite', server),
    ).toBeUndefined()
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
