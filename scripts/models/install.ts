/**
 * `pnpm models:install`: downloads every AI model the app can run, about 6 GB
 * the first time, and checks each file against its pinned fingerprint. Files
 * already there are only checked. Run it before the end-to-end tests and
 * before the app is started on a new machine, so nobody waits for a download.
 */
import path from 'node:path'

import { everyOnnxModel } from '@/lib/ai/every-model'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'
import { installModelFiles, installModels } from '@/lib/images/model-install'
import {
  DEFAULT_UPSCALE_MODEL,
  MODELS_ROOT,
  findModel,
} from '@/lib/images/upscale-models'

function report(name: string, files: ReadonlyArray<{ downloaded: boolean }>) {
  const downloaded = files.filter((file) => file.downloaded).length
  console.log(
    downloaded === 0
      ? `${name}: ready`
      : `${name}: downloaded ${downloaded} of ${files.length} files`,
  )
}

for (const { directory, files } of everyOnnxModel()) {
  report(
    directory,
    await installModelFiles({
      directory: path.resolve(ONNX_MODELS_ROOT, directory),
      files,
    }),
  )
}

const upscaler = findModel(DEFAULT_UPSCALE_MODEL)
if (upscaler === undefined) {
  throw new Error(`The upscale model ${DEFAULT_UPSCALE_MODEL} is not pinned.`)
}
report(
  upscaler.name,
  await installModels(path.resolve(MODELS_ROOT), [upscaler]),
)
