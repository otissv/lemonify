import sharp from 'sharp'

import type { Lut } from '../../features/luts/lut.ts'
import { LutInput, applyLut } from '../../features/luts/lut-lookup.ts'

/** Project-relative path of the picture every LUT is previewed on. */
export const LUT_PREVIEW_SAMPLE = 'lut-preview/sample.jpg'
/** The side of that picture and of each preview: twice a tile's width, for dense screens. */
export const LUT_PREVIEW_SIZE = 320
const QUALITY = 82

type Pixels = { data: Uint8Array; width: number; height: number }

/** Shows LUTs on the sample picture, which is read once. */
export class LutPreview {
  readonly #sample: string
  #pixels: Promise<Pixels> | undefined

  constructor(sample: string) {
    this.#sample = sample
  }

  /** The sample through the LUT, read as sRGB, as a WebP. */
  async render(lut: Lut): Promise<Buffer> {
    const { data, width, height } = await this.#read()
    const looked = applyLut(data, lut, LutInput.Srgb)
    return sharp(looked, { raw: { width, height, channels: 4 } })
      .removeAlpha()
      .webp({ quality: QUALITY })
      .toBuffer()
  }

  #read(): Promise<Pixels> {
    this.#pixels ??= sharp(this.#sample)
      .toColourspace('srgb')
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
      .then(({ data, info }) => ({
        data,
        width: info.width,
        height: info.height,
      }))
      .catch((error: unknown) => {
        this.#pixels = undefined
        throw error
      })
    return this.#pixels
  }
}
