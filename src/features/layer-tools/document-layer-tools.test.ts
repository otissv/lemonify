import { describe, expect, it } from 'vitest'

import { BRUSH_TOOL } from '@/features/painting/brush-tool'
import { ERASER_TOOL } from '@/features/painting/eraser-tool'
import { SMUDGE_TOOL } from '@/features/painting/smudge-tool'

import { LAYER_TOOLS } from './document-layer-tools'

describe("a document's layer tools", () => {
  it('are the brush, the eraser, then the smudge', () => {
    expect(LAYER_TOOLS).toEqual([BRUSH_TOOL, ERASER_TOOL, SMUDGE_TOOL])
  })
})
