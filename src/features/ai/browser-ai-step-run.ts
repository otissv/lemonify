import { AI_TOOLS, AiToolId } from '@/features/ai/ai-tools'
import type { AiWork } from '@/features/ai/ai-tools'
import {
  aiStepPicture,
  saveAiStepResult,
} from '@/features/ai/browser-ai-step-functions'
import { browserColourise } from '@/features/ai/browser-colourise'
import { browserTiledModel } from '@/features/ai/browser-tiled-model'
import { browserFaceRestore } from '@/features/ai/browser-face-restore'
import { browserMatte } from '@/features/ai/browser-onnx'
import type { ModelProgress } from '@/features/ai/browser-onnx'
import {
  base64Of,
  bytesOf,
  decodedPixels,
  encodedPicture,
} from '@/features/ai/browser-pictures'
import {
  ColouriseRunsOn,
  findColouriseModel,
} from '@/lib/ai/colourise-catalogue'
import { DeblurRunsOn, deblurModelFor } from '@/lib/ai/deblur-catalogue'
import { LowLightRunsOn, findLowLightModel } from '@/lib/ai/low-light-catalogue'
import { DenoiseRunsOn, findDenoiseModel } from '@/lib/ai/denoise-catalogue'
import { OnnxRunsOn, findOnnxModel } from '@/lib/ai/onnx-catalogue'
import {
  FaceRestoreRunsOn,
  findFaceRestoreModel,
} from '@/lib/ai/face-restore-catalogue'

/** An AI step this browser cannot work out, with the reason to show. */
export class BrowserAiStepError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BrowserAiStepError'
  }
}

/** Where the AI step is and how the run reports and stops. */
export interface BrowserAiStepRun {
  documentId: string
  stepId: string
  signal: AbortSignal
  onDownload: ModelProgress
  onWork: ModelProgress
}

interface Picture {
  pixels: Uint8Array
  width: number
  height: number
}

const RGBA = 4
const OPAQUE = 255

/** A matte's greys as an opaque RGBA picture, which is what a kept result is. */
function greyPicture(greys: Uint8Array): Uint8Array {
  const pixels = new Uint8Array(greys.length * RGBA)
  for (const [index, grey] of greys.entries()) {
    const at = index * RGBA
    pixels[at] = grey
    pixels[at + 1] = grey
    pixels[at + 2] = grey
    pixels[at + 3] = OPAQUE
  }
  return pixels
}

async function workedOut(
  tool: AiWork,
  picture: Picture,
  run: BrowserAiStepRun,
): Promise<Picture> {
  switch (tool.tool) {
    case AiToolId.Denoise: {
      const model = findDenoiseModel(
        AiToolId.Denoise,
        tool.settings.model,
        DenoiseRunsOn.Browser,
      )
      if (model === undefined)
        throw new BrowserAiStepError(
          `The model "${tool.settings.model}" does not run in the browser.`,
        )
      const pixels = await browserTiledModel(
        model,
        picture.pixels,
        picture.width,
        picture.height,
        run,
      )
      return { ...picture, pixels }
    }
    case AiToolId.FaceRestore: {
      const model = findFaceRestoreModel(
        tool.settings.model,
        FaceRestoreRunsOn.Browser,
      )
      if (model === undefined)
        throw new BrowserAiStepError(
          `The model "${tool.settings.model}" does not run in the browser.`,
        )
      const pixels = await browserFaceRestore(
        model,
        picture.pixels,
        picture.width,
        picture.height,
        tool.settings.strength,
        run,
      )
      return { ...picture, pixels }
    }
    case AiToolId.Colourise: {
      const model = findColouriseModel(
        AiToolId.Colourise,
        tool.settings.model,
        ColouriseRunsOn.Browser,
      )
      if (model === undefined)
        throw new BrowserAiStepError(
          `The model "${tool.settings.model}" does not run in the browser.`,
        )
      const pixels = await browserColourise(
        model,
        picture.pixels,
        picture.width,
        picture.height,
        run,
      )
      return { ...picture, pixels }
    }
    case AiToolId.Deblur: {
      const pixels = await browserTiledModel(
        deblurModelFor(tool.settings.blur, DeblurRunsOn.Browser),
        picture.pixels,
        picture.width,
        picture.height,
        run,
      )
      return { ...picture, pixels }
    }
    case AiToolId.LowLight: {
      const model = findLowLightModel(
        tool.settings.model,
        LowLightRunsOn.Browser,
      )
      if (model === undefined)
        throw new BrowserAiStepError(
          `The model "${tool.settings.model}" does not run in the browser.`,
        )
      const pixels = await browserTiledModel(
        model,
        picture.pixels,
        picture.width,
        picture.height,
        run,
      )
      return { ...picture, pixels }
    }
    case AiToolId.Saliency: {
      const model = findOnnxModel(
        AiToolId.Saliency,
        tool.settings.model,
        OnnxRunsOn.Browser,
      )
      if (model === undefined)
        throw new BrowserAiStepError(
          `The model "${tool.settings.model}" does not run in the browser.`,
        )
      const greys = await browserMatte(
        model,
        new Uint8ClampedArray(
          picture.pixels.buffer,
          picture.pixels.byteOffset,
          picture.pixels.byteLength,
        ),
        picture.width,
        picture.height,
        run.onDownload,
      )
      return { ...picture, pixels: greyPicture(greys) }
    }
    case AiToolId.Upscale:
      throw new BrowserAiStepError(
        `${AI_TOOLS[tool.tool].label} runs only on the server.`,
      )
  }
}

/**
 * One AI step worked out in this browser on WebGPU (AI tools decision 38):
 * the core draws the picture before the step, the browser runs the tool's
 * model on it, and the core checks and keeps what comes back as the step's
 * Result, under the key of the picture it was worked out from.
 */
export async function runAiStepInBrowser(
  tool: AiWork,
  run: BrowserAiStepRun,
): Promise<void> {
  const place = { documentId: run.documentId, stepId: run.stepId }
  const { picture, key } = await aiStepPicture({ data: place })
  run.signal.throwIfAborted()
  const decoded = await decodedPixels(bytesOf(picture))
  const result = await workedOut(
    tool,
    {
      pixels: new Uint8Array(
        decoded.data.buffer,
        decoded.data.byteOffset,
        decoded.data.byteLength,
      ),
      width: decoded.width,
      height: decoded.height,
    },
    run,
  )
  const png = await encodedPicture(result.pixels, result.width, result.height)
  run.signal.throwIfAborted()
  await saveAiStepResult({
    data: { request: { ...place, key }, result: base64Of(png) },
  })
}
