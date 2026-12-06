/** The layer tools that make a mask, by id, sharing the pixel layer's tool definitions (painting decisions 27 and 39): the brush and eraser paint it, and the shapes and gradient add editable parts to its list (masks decision 18). */
export const MASK_TOOL_IDS: ReadonlyArray<string> = [
  'brush',
  'eraser',
  'rectangle',
  'ellipse',
  'polyline',
  'gradient',
]
