import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  ColouriseRunsOn,
  colouriseModelFile,
  defaultColouriseModel,
  findColouriseModel,
} from './colourise-catalogue'

const RELEASE =
  'https://github.com/otissv/lemonify/releases/download/models-ddcolor-1/'

describe('the colourising catalogue (AI tools decisions 60, 61 and 63)', () => {
  it("pins our fp32 export of DDColor large on Lemonify's models-ddcolor-1 release by SHA-256, with DDColor's Apache-2.0 licence file", () => {
    const model = defaultColouriseModel(
      AiToolId.Colourise,
      ColouriseRunsOn.Server,
    )
    expect(model.name).toBe('ddcolor-large')
    expect(model.file).toEqual({
      name: 'ddcolor_modelscope_512_fp32.onnx',
      url: `${RELEASE}ddcolor_modelscope_512_fp32.onnx`,
      sha256:
        'c92e741fd34a61fbdb9801bf7dda2d2f83e317fbd2a7fa1647cfa763b113024f',
      bytes: 979599968,
    })
    expect(model.licenceFile).toEqual({
      name: 'LICENSE',
      url: `${RELEASE}LICENSE`,
      sha256:
        '43070e2d4e532684de521b885f385d0841030efa2b1a20bafb76133a5e1379c1',
      bytes: 11356,
    })
    expect(model.licence.name).toBe('Apache-2.0')
    expect(model.input).toEqual({ name: 'input', size: 512 })
    expect(model.output).toEqual({ name: 'output' })
  })

  it('makes room for the 2378 MiB it was measured to need on the GPU', () => {
    const model = defaultColouriseModel(
      AiToolId.Colourise,
      ColouriseRunsOn.Server,
    )
    expect(model.gpuBytes).toBeGreaterThanOrEqual(2378 * 1024 * 1024)
  })

  it('runs the same file on the server and in the browser', () => {
    expect(
      defaultColouriseModel(AiToolId.Colourise, ColouriseRunsOn.Browser),
    ).toBe(defaultColouriseModel(AiToolId.Colourise, ColouriseRunsOn.Server))
  })

  it('finds a model by tool and name, and nothing for another tool', () => {
    expect(
      findColouriseModel(
        AiToolId.Colourise,
        'ddcolor-large',
        ColouriseRunsOn.Server,
      )?.name,
    ).toBe('ddcolor-large')
    expect(
      findColouriseModel(AiToolId.Colourise, 'other', ColouriseRunsOn.Server),
    ).toBeUndefined()
    expect(() =>
      defaultColouriseModel(AiToolId.Denoise, ColouriseRunsOn.Server),
    ).toThrow(RangeError)
  })

  it('gives the browser only the model file by its name', () => {
    const model = defaultColouriseModel(
      AiToolId.Colourise,
      ColouriseRunsOn.Server,
    )
    expect(colouriseModelFile(model, model.file.name)).toBe(model.file)
    expect(colouriseModelFile(model, 'LICENSE')).toBeUndefined()
  })
})
