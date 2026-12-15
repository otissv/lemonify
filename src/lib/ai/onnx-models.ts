import path from 'node:path'

import { installModelFiles } from '../images/model-install.ts'
import type { Fetcher } from '../images/model-install.ts'
import type { ColouriseModel } from './colourise-catalogue.ts'
import type { DeblurModel } from './deblur-catalogue.ts'
import type { LowLightModel } from './low-light-catalogue.ts'
import type { DenoiseModel } from './denoise-catalogue.ts'
import { faceRestoreModelFiles } from './face-restore-catalogue.ts'
import type { FaceRestoreModel } from './face-restore-catalogue.ts'
import type { InpaintModel } from './inpaint-catalogue.ts'
import type { OnnxModel } from './onnx-catalogue.ts'
import { captionModelFiles } from './caption-catalogue.ts'
import { generativeFillModelFiles } from './generative-fill-catalogue.ts'
import type { GenerativeFillModel } from './generative-fill-catalogue.ts'
import {
  textDetectorFiles,
  textReadingManifest,
  textScriptFiles,
} from './text-reading-catalogue.ts'
import type { TextScript } from './text-reading-catalogue.ts'
import type { CaptionModel } from './caption-catalogue.ts'
import { searchModelFiles } from './search-catalogue.ts'
import type { SearchModel } from './search-catalogue.ts'
import { segmentModelFiles } from './segment-catalogue.ts'
import type { SegmentModel } from './segment-catalogue.ts'

/** Project-relative folder that holds the downloaded ONNX models. */
export const ONNX_MODELS_ROOT = '.tools/onnx-models'

/** Where a model's file is kept below `root`. */
export function onnxModelPath(root: string, model: OnnxModel): string {
  return path.join(root, model.directory, model.file.name)
}

/** Downloads the model and its licence file into `root` unless they are there with the pinned fingerprints; gives the model file's path. */
export async function installOnnxModel(
  root: string,
  model: OnnxModel,
  fetcher?: Fetcher,
): Promise<string> {
  await installModelFiles({
    directory: path.join(root, model.directory),
    files: [model.file, model.licenceFile],
    fetch: fetcher,
  })
  return onnxModelPath(root, model)
}

/** Downloads an inpainting model and its licence file into `root` unless they are there with the pinned fingerprints (AI tools decisions 6 and 16); gives the model file's path. */
export async function installInpaintModel(
  root: string,
  model: InpaintModel,
  fetcher?: Fetcher,
): Promise<string> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: [model.file, model.licenceFile],
    fetch: fetcher,
  })
  return path.join(directory, model.file.name)
}

/** Downloads a denoising model and its licence file into `root` unless they are there with the pinned fingerprints (AI tools decisions 6 and 35); gives the model file's path. */
export async function installDenoiseModel(
  root: string,
  model: DenoiseModel,
  fetcher?: Fetcher,
): Promise<string> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: [model.file, model.licenceFile],
    fetch: fetcher,
  })
  return path.join(directory, model.file.name)
}

/** Downloads a colourising model and its licence file into `root` unless they are there with the pinned fingerprints (AI tools decisions 6, 60 and 61); gives the model file's path. */
export async function installColouriseModel(
  root: string,
  model: ColouriseModel,
  fetcher?: Fetcher,
): Promise<string> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: [model.file, model.licenceFile],
    fetch: fetcher,
  })
  return path.join(directory, model.file.name)
}

/** Downloads a deblurring model and its licence file into `root` unless they are there with the pinned fingerprints (AI tools decisions 6, 65 and 67); gives the model file's path. */
export async function installDeblurModel(
  root: string,
  model: DeblurModel,
  fetcher?: Fetcher,
): Promise<string> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: [model.file, model.licenceFile],
    fetch: fetcher,
  })
  return path.join(directory, model.file.name)
}

/** Downloads a low-light model and its licence file into `root` unless they are there with the pinned fingerprints (AI tools decisions 6, 71 and 72); gives the model file's path. */
export async function installLowLightModel(
  root: string,
  model: LowLightModel,
  fetcher?: Fetcher,
): Promise<string> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: [model.file, model.licenceFile],
    fetch: fetcher,
  })
  return path.join(directory, model.file.name)
}

/** Where a search model's files are, once installed. */
export interface SearchModelPaths {
  picture: string
  text: string
  tokenizer: string
}

/** Downloads a search model's picture and text models, its tokenizer and its licence file into one folder of `root` unless they are there with the pinned fingerprints (AI tools decisions 6 and 77); gives their paths. */
export async function installSearchModel(
  root: string,
  model: SearchModel,
  fetcher?: Fetcher,
): Promise<SearchModelPaths> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: searchModelFiles(model),
    fetch: fetcher,
  })
  return {
    picture: path.join(directory, model.picture.file.name),
    text: path.join(directory, model.text.file.name),
    tokenizer: path.join(directory, model.text.tokenizer.name),
  }
}

/** Where a caption model's graphs and tokenizer are, once installed. */
export interface CaptionModelPaths {
  vision: string
  embed: string
  encoder: string
  decoder: string
  tokenizer: string
}

/** Downloads a caption model's four graphs, its tokenizer and its licence file into one folder of `root` unless they are there with the pinned fingerprints (AI tools decisions 6, 85 and 91); gives their paths. */
export async function installCaptionModel(
  root: string,
  model: CaptionModel,
  fetcher?: Fetcher,
): Promise<CaptionModelPaths> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: captionModelFiles(model),
    fetch: fetcher,
  })
  return {
    vision: path.join(directory, model.vision.file.name),
    embed: path.join(directory, model.embed.file.name),
    encoder: path.join(directory, model.encoder.file.name),
    decoder: path.join(directory, model.decoder.file.name),
    tokenizer: path.join(directory, model.tokenizer.name),
  }
}

/** Downloads text reading's text finder and its licence file into its folder of `root` unless they are there with the pinned fingerprints (AI tools decisions 6 and 97); gives the finder's path. */
export async function installTextDetector(
  root: string,
  fetcher?: Fetcher,
): Promise<string> {
  const { detector } = textReadingManifest()
  const directory = path.join(root, detector.directory)
  await installModelFiles({
    directory,
    files: textDetectorFiles(),
    fetch: fetcher,
  })
  return path.join(directory, detector.file.name)
}

/** Where a script's reader and its dictionary are, once installed. */
export interface TextScriptPaths {
  reader: string
  dictionary: string
}

/** Downloads a script's reader and dictionary into text reading's folder of `root` unless they are there with the pinned fingerprints (AI tools decisions 6 and 93); gives their paths. */
export async function installTextScript(
  root: string,
  script: TextScript,
  fetcher?: Fetcher,
): Promise<TextScriptPaths> {
  const directory = path.join(root, textReadingManifest().detector.directory)
  await installModelFiles({
    directory,
    files: textScriptFiles(script),
    fetch: fetcher,
  })
  return {
    reader: path.join(directory, script.file.name),
    dictionary: path.join(directory, script.dictionary.name),
  }
}

/** Where Face restoration's two models are, once installed. */
export interface FaceRestoreModelPaths {
  restorer: string
  detector: string
}

/** Downloads Face restoration's restoring model, its face finder and both licence files into one folder of `root` unless they are there with the pinned fingerprints (AI tools decisions 6 and 41); gives the two models' paths. */
export async function installFaceRestoreModel(
  root: string,
  model: FaceRestoreModel,
  fetcher?: Fetcher,
): Promise<FaceRestoreModelPaths> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: faceRestoreModelFiles(model),
    fetch: fetcher,
  })
  return {
    restorer: path.join(directory, model.file.name),
    detector: path.join(directory, model.detector.file.name),
  }
}

/** Where a segmentation model's two graphs are, once installed. */
export interface SegmentModelPaths {
  encoder: string
  decoder: string
}

/** Downloads a segmentation model's graphs, their weights and its licence file into one folder of `root` unless they are there with the pinned fingerprints (AI tools decision 6); gives the graphs' paths. */
export async function installSegmentModel(
  root: string,
  model: SegmentModel,
  fetcher?: Fetcher,
): Promise<SegmentModelPaths> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: [...segmentModelFiles(model), model.licenceFile],
    fetch: fetcher,
  })
  return {
    encoder: path.join(directory, model.encoder.graph.name),
    decoder: path.join(directory, model.decoder.graph.name),
  }
}

/** Where generative fill's graphs, tokenizer and embeddings are, once installed; each graph's weights files sit beside it. */
export interface GenerativeFillModelPaths {
  vocab: string
  merges: string
  textEncoder: string
  prior: string
  clipMean: string
  clipStd: string
  blankEmbedding: string
  decoder: string
  movqEncoder: string
  movqDecoder: string
}

/** Downloads generative fill's five graphs, their weights, the CLIP tokenizer, the prior's embeddings and the licence file into one folder of `root` unless they are there with the pinned fingerprints (AI tools decisions 6 and 107); gives their paths. */
export async function installGenerativeFillModel(
  root: string,
  model: GenerativeFillModel,
  fetcher?: Fetcher,
): Promise<GenerativeFillModelPaths> {
  const directory = path.join(root, model.directory)
  await installModelFiles({
    directory,
    files: generativeFillModelFiles(model),
    fetch: fetcher,
  })
  const at = (file: { name: string }): string => path.join(directory, file.name)
  return {
    vocab: at(model.tokenizer.vocab),
    merges: at(model.tokenizer.merges),
    textEncoder: at(model.textEncoder.graph),
    prior: at(model.prior.graph),
    clipMean: at(model.prior.clipMean),
    clipStd: at(model.prior.clipStd),
    blankEmbedding: at(model.prior.blankEmbedding),
    decoder: at(model.decoder.graph),
    movqEncoder: at(model.movqEncoder.graph),
    movqDecoder: at(model.movqDecoder.graph),
  }
}
