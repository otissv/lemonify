import { describe, expect, it } from 'vitest'

import {
  captionModelFiles,
  defaultCaptionModel,
  findCaptionModel,
} from './caption-catalogue'

const REPO =
  'https://huggingface.co/onnx-community/Florence-2-base-ft/resolve/e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f/'

describe('the caption catalogue (AI tools decisions 85 and 91)', () => {
  it("pins Florence-2 base's four fp32 graphs and tokenizer at commit e88a44e by SHA-256", () => {
    const model = defaultCaptionModel()
    expect(model.name).toBe('florence-2-base-ft')
    expect(model.vision.file).toEqual({
      name: 'vision_encoder.onnx',
      url: `${REPO}onnx/vision_encoder.onnx`,
      sha256:
        'd67258cdfdebfa21285dad9e7bd4bd99725236d0aaef9e474a1b24a6ec471351',
      bytes: 366549825,
    })
    expect(model.embed.file.sha256).toBe(
      '90cae3deb6406938c676a35b5246db02b478c9cc8cf93508361be80c05babf95',
    )
    expect(model.encoder.file.sha256).toBe(
      'cb0bccc232c64290397f5e1235eb3e1fa6ccf8c5afed9216480ee4eed80737fc',
    )
    expect(model.decoder.file).toMatchObject({
      url: `${REPO}onnx/decoder_model_merged.onnx`,
      sha256:
        '5207affad8815294233b8679ee9ecb614906f819a1890d95a01b9ca68c392a79',
      bytes: 388421753,
    })
    expect(model.tokenizer.url).toBe(`${REPO}tokenizer.json`)
  })

  it("takes the MIT licence file from Microsoft's own repository at commit f6c1a25", () => {
    const model = defaultCaptionModel()
    expect(model.licence.name).toBe('MIT')
    expect(model.licenceFile).toMatchObject({
      name: 'LICENSE',
      url: 'https://huggingface.co/microsoft/Florence-2-base-ft/resolve/f6c1a25888ffc1d945ee8a1a77ac833c7303d46e/LICENSE',
      bytes: 1141,
    })
  })

  it('asks for one sentence with the short-caption prompt (decision 87), decoding greedily with no run of three tokens twice', () => {
    const { prompt, decoding, vision } = defaultCaptionModel()
    expect(prompt).toEqual({
      text: 'What does the image describe?',
      ids: [0, 2264, 473, 5, 2274, 6190, 116, 2],
    })
    expect(decoding).toEqual({
      start: 2,
      first: 0,
      end: 2,
      maxTokens: 60,
      noRepeatNgram: 3,
      unanswerable: 'unanswerable',
    })
    expect(vision.input).toEqual({
      name: 'pixel_values',
      size: 768,
      mean: [0.485, 0.456, 0.406],
      std: [0.229, 0.224, 0.225],
    })
  })

  it('lists every file to download, the licence file last, and finds the model by name', () => {
    const model = defaultCaptionModel()
    expect(captionModelFiles(model).map(({ name }) => name)).toEqual([
      'vision_encoder.onnx',
      'embed_tokens.onnx',
      'encoder_model.onnx',
      'decoder_model_merged.onnx',
      'tokenizer.json',
      'LICENSE',
    ])
    expect(findCaptionModel('florence-2-base-ft')).toBe(model)
    expect(findCaptionModel('nope')).toBeUndefined()
  })
})
