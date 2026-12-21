import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  defaultInpaintModel,
  findInpaintModel,
  inpaintModelFile,
  inpaintModelManifest,
} from './inpaint-catalogue'

describe('the inpainting catalogue (AI tools decisions 6 and 16)', () => {
  it('pins LaMa at its commit by SHA-256, with its Apache-2.0 licence file', () => {
    const model = defaultInpaintModel(AiToolId.ObjectRemoval)
    expect(model.name).toBe('lama')
    expect(model.file).toEqual({
      name: 'lama_fp32.onnx',
      url: 'https://huggingface.co/Carve/LaMa-ONNX/resolve/c3c0c9e468934d62e79c329e35d82dd09ff8c444/lama_fp32.onnx',
      sha256:
        '1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6',
      bytes: 208044816,
    })
    expect(model.licenceFile.url).toBe(
      'https://raw.githubusercontent.com/advimman/lama/786f5936b27fb3dacd2b1ad799e4de968ea697e7/LICENSE',
    )
    expect(model.licenceFile.sha256).toBe(
      '4ceeeac5a802e86c413c22b16cce8e9a22027b0250c97e6f8ac97c14cf0542c0',
    )
    expect(model.licence.name).toBe('Apache-2.0')
  })

  it("names the model's tensors and its 512 square", () => {
    const { input, output } = defaultInpaintModel(AiToolId.ObjectRemoval)
    expect(input).toEqual({
      image: 'image',
      mask: 'mask',
      size: 512,
      minimum: 128,
    })
    expect(output).toEqual({ name: 'output', max: 255 })
  })

  it('finds a model by tool and name, and nothing for another tool', () => {
    expect(findInpaintModel(AiToolId.ObjectRemoval, 'lama')?.name).toBe('lama')
    expect(findInpaintModel(AiToolId.ObjectRemoval, 'other')).toBeUndefined()
    expect(findInpaintModel(AiToolId.ClickSelect, 'lama')).toBeUndefined()
    expect(() => defaultInpaintModel(AiToolId.ClickSelect)).toThrow(RangeError)
  })

  it('gives the browser only the model file by its name', () => {
    const model = defaultInpaintModel(AiToolId.ObjectRemoval)
    expect(inpaintModelFile(model, 'lama_fp32.onnx')).toBe(model.file)
    expect(inpaintModelFile(model, 'LICENSE')).toBeUndefined()
    expect(inpaintModelManifest().models).toHaveLength(1)
  })
})
