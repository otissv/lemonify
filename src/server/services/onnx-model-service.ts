import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

import { onnxModelManifest, OnnxRunsOn } from '@/lib/ai/onnx-catalogue'
import type { OnnxModel } from '@/lib/ai/onnx-catalogue'
import {
  inpaintModelFile,
  inpaintModelManifest,
} from '@/lib/ai/inpaint-catalogue'
import type { InpaintModel } from '@/lib/ai/inpaint-catalogue'
import {
  DenoiseRunsOn,
  denoiseModelFile,
  denoiseModelManifest,
} from '@/lib/ai/denoise-catalogue'
import type { DenoiseModel } from '@/lib/ai/denoise-catalogue'
import {
  FaceRestoreRunsOn,
  faceRestoreModelFile,
  faceRestoreModelManifest,
} from '@/lib/ai/face-restore-catalogue'
import type { FaceRestoreModel } from '@/lib/ai/face-restore-catalogue'
import {
  ColouriseRunsOn,
  colouriseModelFile,
  colouriseModelManifest,
} from '@/lib/ai/colourise-catalogue'
import type { ColouriseModel } from '@/lib/ai/colourise-catalogue'
import {
  DeblurRunsOn,
  deblurModelFile,
  deblurModelsFor,
} from '@/lib/ai/deblur-catalogue'
import type { DeblurModel } from '@/lib/ai/deblur-catalogue'
import {
  LowLightRunsOn,
  lowLightModelFile,
  lowLightModelsFor,
} from '@/lib/ai/low-light-catalogue'
import type { LowLightModel } from '@/lib/ai/low-light-catalogue'
import type { FaceRestoreModelPaths } from '@/lib/ai/onnx-models'
import {
  installColouriseModel,
  installDeblurModel,
  installLowLightModel,
  installDenoiseModel,
  installFaceRestoreModel,
  installInpaintModel,
  installOnnxModel,
  installSegmentModel,
} from '@/lib/ai/onnx-models'
import type { SegmentModelPaths } from '@/lib/ai/onnx-models'
import {
  segmentModelFile,
  segmentModelManifest,
} from '@/lib/ai/segment-catalogue'
import type { SegmentModel } from '@/lib/ai/segment-catalogue'

import { NotFoundError } from '../errors.ts'
import type { FileToStream } from '../http/stream-response.ts'

const MISSING = 'There is no such model file for the browser.'

export interface OnnxModelServiceDeps {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  /** Downloads a matting model unless it is kept with its pinned fingerprint; the real installer unless a test stands in. */
  installMatte?: (root: string, model: OnnxModel) => Promise<string>
  installSegment?: (
    root: string,
    model: SegmentModel,
  ) => Promise<SegmentModelPaths>
  installInpaint?: (root: string, model: InpaintModel) => Promise<string>
  installDenoise?: (root: string, model: DenoiseModel) => Promise<string>
  installColourise?: (root: string, model: ColouriseModel) => Promise<string>
  installDeblur?: (root: string, model: DeblurModel) => Promise<string>
  installLowLight?: (root: string, model: LowLightModel) => Promise<string>
  installFaceRestore?: (
    root: string,
    model: FaceRestoreModel,
  ) => Promise<FaceRestoreModelPaths>
}

async function streamed(file: string): Promise<FileToStream> {
  const { size } = await stat(file)
  return {
    stream: createReadStream(file),
    mediaType: 'application/octet-stream',
    bytes: size,
    immutable: true,
  }
}

/**
 * The model files the browser runs (AI tools decisions 7, 11 and 12), from
 * the server's copies checked against their pinned fingerprints, so the
 * browser fetches them from this site rather than from where they are
 * published. Only the files the catalogues name for the browser are served:
 * a matting model's one file when it runs there, every graph and weights
 * file of a segmentation model, which runs in both places, and an inpainting
 * model's one file, which does too (decision 17), as does a denoising
 * model's (decision 38) and each of Face restoration's two models, the
 * restoring model and its face finder (decision 44), and a colourising
 * model's one file (decision 63), and each deblurring model's one file
 * (decision 69), and a low-light model's one file (decision 74).
 */
export class OnnxModelService {
  readonly #deps: OnnxModelServiceDeps

  constructor(deps: OnnxModelServiceDeps) {
    this.#deps = deps
  }

  async browserFile(name: string, fileName: string): Promise<FileToStream> {
    const { modelsRoot } = this.#deps
    const matte = onnxModelManifest().models.find(
      (model) =>
        model.name === name && model.runsOn.includes(OnnxRunsOn.Browser),
    )
    if (matte !== undefined) {
      if (matte.file.name !== fileName) throw new NotFoundError(MISSING)
      const install = this.#deps.installMatte ?? installOnnxModel
      return streamed(await install(modelsRoot, matte))
    }
    const inpaint = inpaintModelManifest().models.find(
      (model) => model.name === name,
    )
    if (inpaint !== undefined) {
      if (inpaintModelFile(inpaint, fileName) === undefined)
        throw new NotFoundError(MISSING)
      const install = this.#deps.installInpaint ?? installInpaintModel
      return streamed(await install(modelsRoot, inpaint))
    }
    const denoise = denoiseModelManifest().models.find(
      (model) =>
        model.name === name && model.runsOn.includes(DenoiseRunsOn.Browser),
    )
    if (denoise !== undefined) {
      if (denoiseModelFile(denoise, fileName) === undefined)
        throw new NotFoundError(MISSING)
      const install = this.#deps.installDenoise ?? installDenoiseModel
      return streamed(await install(modelsRoot, denoise))
    }
    const colourise = colouriseModelManifest().models.find(
      (model) =>
        model.name === name && model.runsOn.includes(ColouriseRunsOn.Browser),
    )
    if (colourise !== undefined) {
      if (colouriseModelFile(colourise, fileName) === undefined)
        throw new NotFoundError(MISSING)
      const install = this.#deps.installColourise ?? installColouriseModel
      return streamed(await install(modelsRoot, colourise))
    }
    const deblur = deblurModelsFor(DeblurRunsOn.Browser).find(
      (model) => model.name === name,
    )
    if (deblur !== undefined) {
      if (deblurModelFile(deblur, fileName) === undefined)
        throw new NotFoundError(MISSING)
      const install = this.#deps.installDeblur ?? installDeblurModel
      return streamed(await install(modelsRoot, deblur))
    }
    const lowLight = lowLightModelsFor(LowLightRunsOn.Browser).find(
      (model) => model.name === name,
    )
    if (lowLight !== undefined) {
      if (lowLightModelFile(lowLight, fileName) === undefined)
        throw new NotFoundError(MISSING)
      const install = this.#deps.installLowLight ?? installLowLightModel
      return streamed(await install(modelsRoot, lowLight))
    }
    const faces = faceRestoreModelManifest().models.find(
      (model) =>
        model.name === name && model.runsOn.includes(FaceRestoreRunsOn.Browser),
    )
    if (faces !== undefined) return this.#faceRestoreFile(faces, fileName)
    const segment = segmentModelManifest().models.find(
      (model) => model.name === name,
    )
    const file =
      segment === undefined ? undefined : segmentModelFile(segment, fileName)
    if (segment === undefined || file === undefined)
      throw new NotFoundError(MISSING)
    const install = this.#deps.installSegment ?? installSegmentModel
    const { encoder } = await install(modelsRoot, segment)
    return streamed(path.join(path.dirname(encoder), file.name))
  }

  async #faceRestoreFile(
    model: FaceRestoreModel,
    fileName: string,
  ): Promise<FileToStream> {
    const file = faceRestoreModelFile(model, fileName)
    if (file === undefined) throw new NotFoundError(MISSING)
    const install = this.#deps.installFaceRestore ?? installFaceRestoreModel
    const { restorer } = await install(this.#deps.modelsRoot, model)
    return streamed(path.join(path.dirname(restorer), file.name))
  }
}
