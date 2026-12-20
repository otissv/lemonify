// @vitest-environment node
import path from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { LUT_PREVIEW_SAMPLE, LUT_PREVIEW_SIZE } from './lut-preview'

describe('the shipped LUT preview picture', () => {
  it('is a square of the preview size', async () => {
    const { width, height } = await sharp(
      path.resolve(LUT_PREVIEW_SAMPLE),
    ).metadata()

    expect([width, height]).toEqual([LUT_PREVIEW_SIZE, LUT_PREVIEW_SIZE])
  })
})
