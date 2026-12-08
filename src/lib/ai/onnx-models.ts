import path from 'node:path'

import { installModelFiles } from '../images/model-install.ts'
import type { Fetcher } from '../images/model-install.ts'
import type { OnnxModel } from './onnx-catalogue.ts'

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
