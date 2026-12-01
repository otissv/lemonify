import { describe, expect, it } from 'vitest'

import { BRUSH_TOOL } from '@/features/painting/brush-tool'
import { ERASER_TOOL } from '@/features/painting/eraser-tool'

import { LAYER_TOOLS } from './document-layer-tools'

describe("a document's layer tools", () => {
  it('are the brush, then the eraser', () => {
    expect(LAYER_TOOLS).toEqual([BRUSH_TOOL, ERASER_TOOL])
  })
})
