import { describe, expect, it } from 'vitest'

import { DeblurBlur } from '@/features/ai/ai-tools'
import {
  DeblurRunsOn,
  deblurModelFile,
  deblurModelFor,
  deblurModelsFor,
} from './deblur-catalogue'

const RELEASE =
  'https://github.com/otissv/lemonify/releases/download/models-restormer-1/'

const LICENCE = {
  name: 'LICENSE',
  url: `${RELEASE}LICENSE`,
  sha256: '2b93776512924bc095ec5d97a79d76cf1ab401ae641d1ae1f46e94f1c53a2e59',
  bytes: 1090,
}

describe('the deblurring catalogue (AI tools decisions 65, 67 and 69)', () => {
  it("pins our fp32 export of Restormer's motion model on Lemonify's models-restormer-1 release by SHA-256, with Restormer's MIT licence file", () => {
    const model = deblurModelFor(DeblurBlur.Motion, DeblurRunsOn.Server)
    expect(model.name).toBe('restormer-motion')
    expect(model.file).toEqual({
      name: 'restormer_motion_512_fp32.onnx',
      url: `${RELEASE}restormer_motion_512_fp32.onnx`,
      sha256:
        '2dfe292f554256400f89a65fd865a788f69376539e31dd730eae08aaa81cc13b',
      bytes: 105575093,
    })
    expect(model.licenceFile).toEqual(LICENCE)
    expect(model.licence.name).toBe('MIT')
    expect(model.input).toEqual({ name: 'input', tile: 512 })
    expect(model.output).toEqual({ name: 'output' })
  })

  it("pins our fp32 export of Restormer's single-image defocus model for focus blur", () => {
    const model = deblurModelFor(DeblurBlur.Focus, DeblurRunsOn.Server)
    expect(model.name).toBe('restormer-defocus')
    expect(model.file).toEqual({
      name: 'restormer_defocus_512_fp32.onnx',
      url: `${RELEASE}restormer_defocus_512_fp32.onnx`,
      sha256:
        '6519310d432f4c0d3c5ab0243ac5d50c21148be289179fce84c6325d35da78c9',
      bytes: 105575093,
    })
    expect(model.licenceFile).toEqual(LICENCE)
  })

  it('keeps each model in a folder of its own', () => {
    const folders = new Set(
      deblurModelsFor(DeblurRunsOn.Server).map((model) => model.directory),
    )
    expect(folders.size).toBe(2)
  })

  it('makes room for the 5.7 GB each was measured to need on the GPU', () => {
    for (const model of deblurModelsFor(DeblurRunsOn.Server))
      expect(model.gpuBytes).toBeGreaterThanOrEqual(5717 * 1024 * 1024)
  })

  it('runs the same files on the server and in the browser', () => {
    for (const blur of Object.values(DeblurBlur))
      expect(deblurModelFor(blur, DeblurRunsOn.Browser)).toBe(
        deblurModelFor(blur, DeblurRunsOn.Server),
      )
  })

  it('gives the browser only the model file by its name', () => {
    const model = deblurModelFor(DeblurBlur.Motion, DeblurRunsOn.Server)
    expect(deblurModelFile(model, model.file.name)).toBe(model.file)
    expect(deblurModelFile(model, 'LICENSE')).toBeUndefined()
  })
})
