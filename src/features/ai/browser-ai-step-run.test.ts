import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'
import {
  BrowserAiStepError,
  runAiStepInBrowser,
} from '@/features/ai/browser-ai-step-run'
import {
  aiStepPicture,
  saveAiStepResult,
} from '@/features/ai/browser-ai-step-functions'
import { browserColourise } from '@/features/ai/browser-colourise'
import { browserTiledModel } from '@/features/ai/browser-tiled-model'
import { browserFaceRestore } from '@/features/ai/browser-face-restore'
import { browserMatte } from '@/features/ai/browser-onnx'
import { decodedPixels, encodedPicture } from '@/features/ai/browser-pictures'

vi.mock('@/features/ai/browser-ai-step-functions', () => ({
  aiStepPicture: vi.fn(),
  saveAiStepResult: vi.fn(),
}))
vi.mock('@/features/ai/browser-tiled-model', () => ({
  browserTiledModel: vi.fn(),
}))
vi.mock('@/features/ai/browser-colourise', () => ({
  browserColourise: vi.fn(),
}))
vi.mock('@/features/ai/browser-onnx', async (original) => ({
  ...(await original<typeof import('@/features/ai/browser-onnx')>()),
  browserMatte: vi.fn(),
}))
vi.mock('@/features/ai/browser-face-restore', () => ({
  browserFaceRestore: vi.fn(),
}))
vi.mock('@/features/ai/browser-pictures', async (original) => ({
  ...(await original<typeof import('@/features/ai/browser-pictures')>()),
  decodedPixels: vi.fn(),
  encodedPicture: vi.fn(),
}))

const KEY = 'a'.repeat(64)
const DENOISE = {
  tool: AiToolId.Denoise,
  settings: { model: 'scunet-real-psnr' },
} as const

function run(signal = new AbortController().signal) {
  return {
    documentId: 'd1',
    stepId: 's1',
    signal,
    onDownload: vi.fn(),
    onWork: vi.fn(),
  }
}

describe('an AI step worked out in this browser (AI tools decision 38)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(aiStepPicture).mockResolvedValue({ picture: 'AAAA', key: KEY })
    vi.mocked(decodedPixels).mockResolvedValue({
      data: new Uint8ClampedArray(2 * 1 * 4).fill(9),
      width: 2,
      height: 1,
    } as ImageData)
    vi.mocked(browserTiledModel).mockResolvedValue(new Uint8Array(8).fill(7))
    vi.mocked(encodedPicture).mockResolvedValue(new Uint8Array([1, 2, 3]))
    vi.mocked(saveAiStepResult).mockResolvedValue({ resultId: 'r' })
  })

  it("denoises the picture before the step with the step's model and saves it under that picture's key", async () => {
    const steps = run()
    await runAiStepInBrowser(DENOISE, steps)
    expect(aiStepPicture).toHaveBeenCalledWith({
      data: { documentId: 'd1', stepId: 's1' },
    })
    const [model, pixels, width, height, progress] =
      vi.mocked(browserTiledModel).mock.calls[0] ?? []
    expect(model?.name).toBe('scunet-real-psnr')
    expect([...(pixels ?? [])]).toEqual(Array(8).fill(9))
    expect([width, height]).toEqual([2, 1])
    expect(progress).toBe(steps)
    expect(encodedPicture).toHaveBeenCalledWith(new Uint8Array(8).fill(7), 2, 1)
    expect(saveAiStepResult).toHaveBeenCalledWith({
      data: {
        request: { documentId: 'd1', stepId: 's1', key: KEY },
        result: 'AQID',
      },
    })
  })

  it("restores the faces of the picture before the step with the step's model and Strength (AI tools decision 44)", async () => {
    vi.mocked(browserFaceRestore).mockResolvedValue(new Uint8Array(8).fill(5))
    const steps = run()
    await runAiStepInBrowser(
      {
        tool: AiToolId.FaceRestore,
        settings: { model: 'restoreformer-pp', strength: 70 },
      },
      steps,
    )
    const [model, pixels, width, height, strength, progress] =
      vi.mocked(browserFaceRestore).mock.calls[0] ?? []
    expect(model?.name).toBe('restoreformer-pp')
    expect([...(pixels ?? [])]).toEqual(Array(8).fill(9))
    expect([width, height, strength]).toEqual([2, 1, 70])
    expect(progress).toBe(steps)
    expect(encodedPicture).toHaveBeenCalledWith(new Uint8Array(8).fill(5), 2, 1)
    expect(saveAiStepResult).toHaveBeenCalledOnce()
  })

  it("colours the picture before the step with the step's model at full Strength, which is drawn over the result (AI tools decisions 63 and 64)", async () => {
    vi.mocked(browserColourise).mockResolvedValue(new Uint8Array(8).fill(4))
    const steps = run()
    await runAiStepInBrowser(
      {
        tool: AiToolId.Colourise,
        settings: { model: 'ddcolor-large', strength: 30 },
      },
      steps,
    )
    const [model, pixels, width, height, progress] =
      vi.mocked(browserColourise).mock.calls[0] ?? []
    expect(model?.name).toBe('ddcolor-large')
    expect([...(pixels ?? [])]).toEqual(Array(8).fill(9))
    expect([width, height]).toEqual([2, 1])
    expect(progress).toBe(steps)
    expect(encodedPicture).toHaveBeenCalledWith(new Uint8Array(8).fill(4), 2, 1)
    expect(saveAiStepResult).toHaveBeenCalledOnce()
  })

  it("runs Deblur's model for the step's blur, at full Strength whatever the step's Strength (AI tools decisions 66, 69 and 70)", async () => {
    vi.mocked(browserTiledModel).mockResolvedValue(new Uint8Array(8).fill(6))
    const steps = run()
    await runAiStepInBrowser(
      {
        tool: AiToolId.Deblur,
        settings: { blur: DeblurBlur.Focus, strength: 30 },
      },
      steps,
    )
    const [model, pixels, width, height, progress] =
      vi.mocked(browserTiledModel).mock.calls[0] ?? []
    expect(model?.name).toBe('restormer-defocus')
    expect([...(pixels ?? [])]).toEqual(Array(8).fill(9))
    expect([width, height]).toEqual([2, 1])
    expect(progress).toBe(steps)
    expect(encodedPicture).toHaveBeenCalledWith(new Uint8Array(8).fill(6), 2, 1)
    expect(saveAiStepResult).toHaveBeenCalledOnce()
  })

  it("runs Low-light enhance's model in tiles, at full Strength whatever the step's Strength (AI tools decisions 73, 74 and 75)", async () => {
    vi.mocked(browserTiledModel).mockResolvedValue(new Uint8Array(8).fill(6))
    const steps = run()
    await runAiStepInBrowser(
      {
        tool: AiToolId.LowLight,
        settings: { model: 'cidnet-generalization', strength: 30 },
      },
      steps,
    )
    const [model, pixels, width, height, progress] =
      vi.mocked(browserTiledModel).mock.calls[0] ?? []
    expect(model?.name).toBe('cidnet-generalization')
    expect(model?.input.tile).toBe(512)
    expect([...(pixels ?? [])]).toEqual(Array(8).fill(9))
    expect([width, height]).toEqual([2, 1])
    expect(progress).toBe(steps)
    expect(encodedPicture).toHaveBeenCalledWith(new Uint8Array(8).fill(6), 2, 1)
    expect(saveAiStepResult).toHaveBeenCalledOnce()
  })

  it('refuses a Low-light enhance model the browser does not have', async () => {
    await expect(
      runAiStepInBrowser(
        { tool: AiToolId.LowLight, settings: { model: 'gone', strength: 100 } },
        run(),
      ),
    ).rejects.toBeInstanceOf(BrowserAiStepError)
  })

  it('refuses a model that does not run in the browser, saving nothing', async () => {
    await expect(
      runAiStepInBrowser(
        { tool: AiToolId.Denoise, settings: { model: 'gone' } },
        run(),
      ),
    ).rejects.toThrow(
      new BrowserAiStepError('The model "gone" does not run in the browser.'),
    )
    expect(saveAiStepResult).not.toHaveBeenCalled()
  })

  it('refuses a tool that runs only on the server', async () => {
    await expect(
      runAiStepInBrowser(
        {
          tool: AiToolId.Upscale,
          settings: { model: 'm', scale: 2, iterations: 1, tta: false },
        },
        run(),
      ),
    ).rejects.toThrow('Upscale runs only on the server.')
  })

  it('saves nothing once the run is cancelled', async () => {
    const controller = new AbortController()
    vi.mocked(browserTiledModel).mockImplementation(async () => {
      controller.abort()
      return new Uint8Array(8)
    })
    await expect(
      runAiStepInBrowser(DENOISE, run(controller.signal)),
    ).rejects.toThrow()
    expect(saveAiStepResult).not.toHaveBeenCalled()
  })
})

describe("a Subject (AI) resize's matte worked out in this browser (AI tools decisions 58 and 59)", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(aiStepPicture).mockResolvedValue({ picture: 'AAAA', key: KEY })
    vi.mocked(decodedPixels).mockResolvedValue({
      data: new Uint8ClampedArray(2 * 1 * 4).fill(9),
      width: 2,
      height: 1,
    } as ImageData)
    vi.mocked(browserMatte).mockResolvedValue(new Uint8Array([0, 255]))
    vi.mocked(encodedPicture).mockResolvedValue(new Uint8Array([1, 2, 3]))
    vi.mocked(saveAiStepResult).mockResolvedValue({ resultId: 'r' })
  })

  it("runs U²-Net on the picture before the resize and saves its matte as an opaque grey picture under that picture's key", async () => {
    const steps = run()
    await runAiStepInBrowser(
      { tool: AiToolId.Saliency, settings: { model: 'u2net' } },
      steps,
    )
    const [model, pixels, width, height, onDownload] =
      vi.mocked(browserMatte).mock.calls[0] ?? []
    expect(model?.name).toBe('u2net')
    expect([...(pixels ?? [])]).toEqual(Array(8).fill(9))
    expect([width, height]).toEqual([2, 1])
    expect(onDownload).toBe(steps.onDownload)
    expect(encodedPicture).toHaveBeenCalledWith(
      new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]),
      2,
      1,
    )
    expect(saveAiStepResult).toHaveBeenCalledWith({
      data: {
        request: { documentId: 'd1', stepId: 's1', key: KEY },
        result: 'AQID',
      },
    })
  })

  it('refuses a model that does not run in the browser', async () => {
    await expect(
      runAiStepInBrowser(
        { tool: AiToolId.Saliency, settings: { model: 'not-a-model' } },
        run(),
      ),
    ).rejects.toThrow(BrowserAiStepError)
    expect(saveAiStepResult).not.toHaveBeenCalled()
  })
})
