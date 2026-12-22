import path from 'node:path'

import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { OnnxCaptionEngine } from './caption-engine.ts'
import type { CaptionEngine } from './caption-engine.ts'
import { OnnxSearchEngine } from './search-engine.ts'
import type { SearchEngine } from './search-engine.ts'
import { OnnxTextReadingEngine } from './text-reading-engine.ts'
import type { TextReadingEngine } from './text-reading-engine.ts'

/** The models every new library picture is run through in the background. */
export type PictureModels = {
  searchEngine: SearchEngine
  captionEngine: CaptionEngine
  textEngine: TextReadingEngine
}

/**
 * SigLIP 2, Florence-2 and PaddleOCR, each loaded when a job first needs it.
 * The tests of `pnpm test`, and the processes they start, get
 * `src/server/testing/stand-in-picture-models.ts` in place of this module.
 */
export function createPictureModels(threads: number): PictureModels {
  const options = { modelsRoot: path.resolve(ONNX_MODELS_ROOT), threads }
  return {
    searchEngine: new OnnxSearchEngine(options),
    captionEngine: new OnnxCaptionEngine(options),
    textEngine: new OnnxTextReadingEngine(options),
  }
}
