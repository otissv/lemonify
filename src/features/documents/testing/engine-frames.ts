import type { EngineFrame } from '@/features/documents/document-render'
import type { StepView } from '@/features/overlay/step-view'
import type { PictureSize } from '@/features/pipeline/canvas'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'

/** A frame of a picture as the engine drawing hands one over, for tests: the whole picture in one tile, whose bitmap is a FakeFrame. */
export interface TestFrame extends EngineFrame {
  bitmap: FakeFrame
}

/** A frame named `key`, showing a picture of `size` in one tile of the same size. */
export function testFrame(
  key: string,
  size: PictureSize = { width: 8, height: 4 },
  view?: StepView,
): TestFrame {
  const bitmap = new FakeFrame(size.width, size.height)
  const tileKey = `${key}:tile`
  return {
    key,
    size,
    overview: {
      level: 0,
      drawn: size,
      tiles: [
        {
          tile: { level: 0, column: 0, row: 0 },
          area: { left: 0, top: 0, ...size },
          key: tileKey,
        },
      ],
    },
    bitmaps: new Map([[tileKey, bitmap]]),
    bitmap,
    ...(view === undefined ? {} : { view }),
  }
}
