import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  DenoiseRunsOn,
  defaultDenoiseModel,
  denoiseModelFile,
  findDenoiseModel,
} from './denoise-catalogue'

describe('the denoising catalogue (AI tools decisions 35, 37 and 38)', () => {
  it('pins SCUNet real PSNR at 512 by SHA-256, with the Apache-2.0 licence file of cszn/SCUNet', () => {
    const model = defaultDenoiseModel(AiToolId.Denoise, DenoiseRunsOn.Server)
    expect(model.name).toBe('scunet-real-psnr')
    expect(model.file).toEqual({
      name: 'scunet_color_real_psnr_512.onnx',
      url: 'https://huggingface.co/artiva-ai/modelos/resolve/2f5528556abb9a543bc2af8f7405b0466bdca82b/scunet_color_real_psnr_512.onnx',
      sha256:
        '2ead3aa0d3c85458cb76480cc96c72b210fcaac24daf369ed65571efc0587141',
      bytes: 74440831,
    })
    expect(model.licenceFile.url).toBe(
      'https://raw.githubusercontent.com/cszn/SCUNet/52e440a80a655b01e0b41e9dd9bfe599bc11625e/LICENSE',
    )
    expect(model.licenceFile.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(model.licence.name).toBe('Apache-2.0')
    expect(model.input).toEqual({ name: 'input', tile: 512 })
    expect(model.output).toEqual({ name: 'output' })
  })

  it('runs the same file on the server and in the browser', () => {
    expect(defaultDenoiseModel(AiToolId.Denoise, DenoiseRunsOn.Browser)).toBe(
      defaultDenoiseModel(AiToolId.Denoise, DenoiseRunsOn.Server),
    )
  })

  it('finds a model by tool and name, and nothing for another tool', () => {
    expect(
      findDenoiseModel(
        AiToolId.Denoise,
        'scunet-real-psnr',
        DenoiseRunsOn.Server,
      )?.name,
    ).toBe('scunet-real-psnr')
    expect(
      findDenoiseModel(AiToolId.Denoise, 'other', DenoiseRunsOn.Server),
    ).toBeUndefined()
    expect(() =>
      defaultDenoiseModel(AiToolId.Upscale, DenoiseRunsOn.Server),
    ).toThrow(RangeError)
  })

  it('gives the browser only the model file by its name', () => {
    const model = defaultDenoiseModel(AiToolId.Denoise, DenoiseRunsOn.Server)
    expect(denoiseModelFile(model, model.file.name)).toBe(model.file)
    expect(denoiseModelFile(model, 'LICENSE')).toBeUndefined()
  })
})
