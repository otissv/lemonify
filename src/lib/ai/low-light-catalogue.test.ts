import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  LowLightRunsOn,
  defaultLowLightModel,
  findLowLightModel,
  lowLightModelFile,
} from './low-light-catalogue'

const RELEASE =
  'https://github.com/otissv/lemonify/releases/download/models-cidnet-1/'

describe('the low-light catalogue (AI tools decisions 71, 72 and 74)', () => {
  it("pins our fp32 export of HVI-CIDNet's Generalization weights on Lemonify's models-cidnet-1 release by SHA-256, with CIDNet's MIT licence file", () => {
    const model = defaultLowLightModel(LowLightRunsOn.Server)
    expect(model.name).toBe('cidnet-generalization')
    expect(model.file).toEqual({
      name: 'cidnet_generalization_fp32.onnx',
      url: `${RELEASE}cidnet_generalization_fp32.onnx`,
      sha256:
        '18dc8f9d15420bd4cdfc2ad9c42c67f8bce63ad86a929118030b607f2e65bb25',
      bytes: 7979066,
    })
    expect(model.licenceFile).toEqual({
      name: 'LICENSE',
      url: `${RELEASE}LICENSE`,
      sha256:
        'e0cf0687956ae87aeca8582874bb9a3539c64401dbcdc50c9c527327ef185be3',
      bytes: 1068,
    })
    expect(model.licence.name).toBe('MIT')
    expect(model.input).toEqual({ name: 'input', tile: 512 })
    expect(model.output).toEqual({ name: 'output' })
  })

  it('makes room for the 1330 MiB a 512 px square was measured to need on the GPU', () => {
    expect(
      defaultLowLightModel(LowLightRunsOn.Server).gpuBytes,
    ).toBeGreaterThanOrEqual(1330 * 1024 * 1024)
  })

  it('runs the same file on the server and in the browser', () => {
    expect(defaultLowLightModel(LowLightRunsOn.Browser)).toBe(
      defaultLowLightModel(LowLightRunsOn.Server),
    )
  })

  it('finds a model by name, and nothing for another name', () => {
    expect(
      findLowLightModel('cidnet-generalization', LowLightRunsOn.Server)?.tool,
    ).toBe(AiToolId.LowLight)
    expect(findLowLightModel('other', LowLightRunsOn.Server)).toBeUndefined()
  })

  it('gives the browser only the model file by its name', () => {
    const model = defaultLowLightModel(LowLightRunsOn.Server)
    expect(lowLightModelFile(model, model.file.name)).toBe(model.file)
    expect(lowLightModelFile(model, 'LICENSE')).toBeUndefined()
  })
})
