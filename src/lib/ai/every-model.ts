import type { PinnedFile } from '../models/pinned.ts'
import { captionModelFiles, captionModelManifest } from './caption-catalogue.ts'
import { colouriseModelManifest } from './colourise-catalogue.ts'
import { deblurModelManifest } from './deblur-catalogue.ts'
import { denoiseModelManifest } from './denoise-catalogue.ts'
import {
  faceRestoreModelFiles,
  faceRestoreModelManifest,
} from './face-restore-catalogue.ts'
import { inpaintModelManifest } from './inpaint-catalogue.ts'
import { lowLightModelManifest } from './low-light-catalogue.ts'
import { onnxModelManifest } from './onnx-catalogue.ts'
import { searchModelFiles, searchModelManifest } from './search-catalogue.ts'
import { segmentModelFiles, segmentModelManifest } from './segment-catalogue.ts'
import {
  textDetectorFiles,
  textReadingManifest,
  textScriptFiles,
} from './text-reading-catalogue.ts'

/** The files of one model and the folder below `ONNX_MODELS_ROOT` they are kept in. */
export type ModelFiles = {
  directory: string
  files: PinnedFile[]
}

function singleFileModels(): ModelFiles[] {
  const models: ModelFiles[] = []
  for (const { directory, file, licenceFile } of [
    ...onnxModelManifest().models,
    ...inpaintModelManifest().models,
    ...denoiseModelManifest().models,
    ...colouriseModelManifest().models,
    ...deblurModelManifest().models,
    ...lowLightModelManifest().models,
  ]) {
    models.push({ directory, files: [file, licenceFile] })
  }
  return models
}

function textReadingModel(): ModelFiles {
  const { detector, scripts } = textReadingManifest()
  const files = textDetectorFiles()
  for (const script of scripts) files.push(...textScriptFiles(script))
  return { directory: detector.directory, files }
}

/** Every model that runs on ONNX Runtime, from every catalogue. */
export function everyOnnxModel(): ModelFiles[] {
  const models = [...singleFileModels(), textReadingModel()]
  for (const model of faceRestoreModelManifest().models)
    models.push({
      directory: model.directory,
      files: faceRestoreModelFiles(model),
    })
  for (const model of segmentModelManifest().models)
    models.push({
      directory: model.directory,
      files: [...segmentModelFiles(model), model.licenceFile],
    })
  for (const model of searchModelManifest().models)
    models.push({ directory: model.directory, files: searchModelFiles(model) })
  for (const model of captionModelManifest().models)
    models.push({ directory: model.directory, files: captionModelFiles(model) })
  return models
}
