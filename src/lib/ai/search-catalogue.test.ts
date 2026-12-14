import { describe, expect, it } from 'vitest'

import {
  defaultSearchModel,
  findSearchModel,
  searchModelFiles,
} from './search-catalogue'

const REPO =
  'https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/'

describe('the search catalogue (AI tools decision 77)', () => {
  it("pins SigLIP 2 base's picture and text models and tokenizer at commit dedd1e3 by SHA-256, with big_vision's Apache 2.0 licence file", () => {
    const model = defaultSearchModel()
    expect(model.name).toBe('siglip2-base-patch16-224')
    expect(model.dimensions).toBe(768)
    expect(model.picture.file).toEqual({
      name: 'vision_model.onnx',
      url: `${REPO}onnx/vision_model.onnx`,
      sha256:
        'c0573e3f4140c3a7c4e9cc5912bd6b26a033b46a6a8e8af26cbea262b163bcad',
      bytes: 371807752,
    })
    expect(model.text.file).toEqual({
      name: 'text_model.onnx',
      url: `${REPO}onnx/text_model.onnx`,
      sha256:
        'baf12d941beabafafb14f7b4adb38dc15be18681b964a84410ec53d9d65e6293',
      bytes: 1129469657,
    })
    expect(model.text.tokenizer.url).toBe(`${REPO}tokenizer.json`)
    expect(model.licence.name).toBe('Apache-2.0')
    expect(model.licenceFile.url).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/google-research\/big_vision\/[0-9a-f]{40}\/LICENSE$/,
    )
  })

  it('gives the picture at 224 by 224, scaled to -1 to 1, and the text lowercased', () => {
    const { picture, text } = defaultSearchModel()
    expect(picture.input).toEqual({
      name: 'pixel_values',
      size: 224,
      mean: [0.5, 0.5, 0.5],
      std: [0.5, 0.5, 0.5],
    })
    expect(text.lowercase).toBe(true)
    expect(picture.output.name).toBe('pooler_output')
    expect(text.output.name).toBe('pooler_output')
  })

  it('lists every file to download in one folder, the licence included', () => {
    const names = searchModelFiles(defaultSearchModel()).map(({ name }) => name)
    expect(names).toEqual([
      'vision_model.onnx',
      'text_model.onnx',
      'tokenizer.json',
      'LICENSE',
    ])
  })

  it('finds a model by name, and nothing for another name', () => {
    expect(findSearchModel('siglip2-base-patch16-224')).toBe(
      defaultSearchModel(),
    )
    expect(findSearchModel('clip')).toBeUndefined()
  })
})
