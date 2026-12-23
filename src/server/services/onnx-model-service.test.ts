// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  ColouriseRunsOn,
  defaultColouriseModel,
} from '@/lib/ai/colourise-catalogue'
import { DenoiseRunsOn, defaultDenoiseModel } from '@/lib/ai/denoise-catalogue'
import { DeblurRunsOn, deblurModelsFor } from '@/lib/ai/deblur-catalogue'
import {
  LowLightRunsOn,
  defaultLowLightModel,
} from '@/lib/ai/low-light-catalogue'
import {
  FaceRestoreRunsOn,
  defaultFaceRestoreModel,
} from '@/lib/ai/face-restore-catalogue'
import { defaultInpaintModel } from '@/lib/ai/inpaint-catalogue'
import { defaultSegmentModel } from '@/lib/ai/segment-catalogue'
import { NotFoundError } from '../errors'
import type { FileToStream } from '../http/stream-response'
import { OnnxModelService } from './onnx-model-service'

let root: string
let installed: string[]
let service: OnnxModelService

async function contentOf(served: FileToStream): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of served.stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString()
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'onnx-model-service-'))
  installed = []
  service = new OnnxModelService({
    modelsRoot: root,
    installMatte: async (_root, model) => {
      installed.push(model.name)
      const file = path.join(root, model.file.name)
      await writeFile(file, 'weights')
      return file
    },
    installSegment: async (_root, model) => {
      installed.push(model.name)
      const directory = path.join(root, model.directory)
      await mkdir(directory, { recursive: true })
      for (const file of [
        model.encoder.graph,
        model.encoder.weights,
        model.decoder.graph,
        model.decoder.weights,
      ])
        await writeFile(path.join(directory, file.name), file.name)
      return {
        encoder: path.join(directory, model.encoder.graph.name),
        decoder: path.join(directory, model.decoder.graph.name),
      }
    },
    installDenoise: async (_root, model) => {
      installed.push(model.name)
      const file = path.join(root, model.file.name)
      await writeFile(file, 'scunet')
      return file
    },
    installLowLight: async (_root, model) => {
      installed.push(model.name)
      const file = path.join(root, model.file.name)
      await writeFile(file, 'cidnet')
      return file
    },
    installDeblur: async (_root, model) => {
      installed.push(model.name)
      const file = path.join(root, model.file.name)
      await writeFile(file, `restormer ${model.blur}`)
      return file
    },
    installColourise: async (_root, model) => {
      installed.push(model.name)
      const file = path.join(root, model.file.name)
      await writeFile(file, 'ddcolor')
      return file
    },
    installFaceRestore: async (_root, model) => {
      installed.push(model.name)
      const directory = path.join(root, model.directory)
      await mkdir(directory, { recursive: true })
      const restorer = path.join(directory, model.file.name)
      const detector = path.join(directory, model.detector.file.name)
      await writeFile(restorer, 'restoreformer')
      await writeFile(detector, 'yunet')
      return { restorer, detector }
    },
    installInpaint: async (_root, model) => {
      installed.push(model.name)
      const file = path.join(root, model.file.name)
      await writeFile(file, 'lama')
      return file
    },
  })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("the model files the browser runs, from the server's checked copies (AI tools decision 11)", () => {
  it("serves Remove background's browser model", async () => {
    const served = await service.browserFile(
      'isnet-general-use',
      'isnet-general-use.onnx',
    )
    expect(installed).toEqual(['isnet-general-use'])
    expect(served).toMatchObject({
      mediaType: 'application/octet-stream',
      bytes: 7,
      immutable: true,
    })
    expect(await contentOf(served)).toBe('weights')
  })

  it("serves each of Click to select's graphs and weights (decision 12)", async () => {
    const model = defaultSegmentModel(AiToolId.ClickSelect)
    const served = await service.browserFile(
      model.name,
      model.decoder.weights.name,
    )
    expect(installed).toEqual([model.name])
    expect(await contentOf(served)).toBe(model.decoder.weights.name)
  })

  it("serves Object removal's model, which runs in both places (decision 17)", async () => {
    const model = defaultInpaintModel(AiToolId.ObjectRemoval)
    const served = await service.browserFile(model.name, model.file.name)
    expect(installed).toEqual([model.name])
    expect(await contentOf(served)).toBe('lama')
    await expect(
      service.browserFile(model.name, model.licenceFile.name),
    ).rejects.toThrow(NotFoundError)
  })

  it("serves Depth map's model, which runs in both places (decision 22)", async () => {
    const served = await service.browserFile(
      'depth-anything-v2-small',
      'model_fp16.onnx',
    )
    expect(installed).toEqual(['depth-anything-v2-small'])
    expect(await contentOf(served)).toBe('weights')
    await expect(
      service.browserFile('depth-anything-v2-small', 'LICENSE'),
    ).rejects.toThrow(NotFoundError)
  })

  it("serves Denoise's model, which runs in both places (decision 38)", async () => {
    const model = defaultDenoiseModel(AiToolId.Denoise, DenoiseRunsOn.Browser)
    const served = await service.browserFile(model.name, model.file.name)
    expect(installed).toEqual([model.name])
    expect(await contentOf(served)).toBe('scunet')
    await expect(
      service.browserFile(model.name, model.licenceFile.name),
    ).rejects.toThrow(NotFoundError)
  })

  it("serves Colourise's model, which runs in both places (decision 63), and not its licence file", async () => {
    const model = defaultColouriseModel(
      AiToolId.Colourise,
      ColouriseRunsOn.Browser,
    )
    const served = await service.browserFile(model.name, model.file.name)
    expect(installed).toEqual([model.name])
    expect(await contentOf(served)).toBe('ddcolor')
    await expect(
      service.browserFile(model.name, model.licenceFile.name),
    ).rejects.toThrow(NotFoundError)
  })

  it("serves Low-light enhance's model, which runs in both places (decision 74), and not its licence file", async () => {
    const model = defaultLowLightModel(LowLightRunsOn.Browser)
    const served = await service.browserFile(model.name, model.file.name)
    expect(installed).toEqual([model.name])
    expect(await contentOf(served)).toBe('cidnet')
    await expect(
      service.browserFile(model.name, model.licenceFile.name),
    ).rejects.toThrow(NotFoundError)
  })

  it("serves each of Deblur's models, which run in both places (decision 69), and not their licence file", async () => {
    const models = deblurModelsFor(DeblurRunsOn.Browser)
    for (const model of models)
      expect(
        await contentOf(await service.browserFile(model.name, model.file.name)),
      ).toBe(`restormer ${model.blur}`)
    expect(installed).toEqual(models.map((model) => model.name))
    for (const model of models)
      await expect(
        service.browserFile(model.name, model.licenceFile.name),
      ).rejects.toThrow(NotFoundError)
  })

  it("serves Face restoration's two models, which run in both places (decision 44), and neither licence file", async () => {
    const model = defaultFaceRestoreModel(FaceRestoreRunsOn.Browser)
    expect(
      await contentOf(await service.browserFile(model.name, model.file.name)),
    ).toBe('restoreformer')
    expect(
      await contentOf(
        await service.browserFile(model.name, model.detector.file.name),
      ),
    ).toBe('yunet')
    expect(installed).toEqual([model.name, model.name])
    for (const file of [model.licenceFile, model.detector.licenceFile])
      await expect(service.browserFile(model.name, file.name)).rejects.toThrow(
        NotFoundError,
      )
  })

  it('serves no model that does not run in the browser, and no file a model does not have', async () => {
    const model = defaultSegmentModel(AiToolId.ClickSelect)
    for (const [name, file] of [
      ['birefnet-lite', 'model_fp16.onnx'],
      ['nope', 'model.onnx'],
      ['isnet-general-use', 'LICENSE.md'],
      [model.name, model.licenceFile.name],
      [model.name, '../../.env'],
    ] as const)
      await expect(service.browserFile(name, file)).rejects.toThrow(
        NotFoundError,
      )
    expect(installed).toEqual([])
  })
})
