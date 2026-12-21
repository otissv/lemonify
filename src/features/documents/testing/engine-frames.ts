import { PreviewStatus } from '@/features/documents/document-render'
import type { EngineFrame } from '@/features/documents/document-render'
import { PictureSourceKind } from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'
import type { StepView } from '@/features/overlay/step-view'
import type { PictureSize } from '@/features/pipeline/canvas'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import { useBrowserPictureStore } from '@/store/browser-picture-store'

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

/** A frame's picture as the page is handed it. */
export type FramePicture = Extract<
  PictureSource,
  { kind: typeof PictureSourceKind.Frame }
>

/** Shows a frame of `id` as the engine drawing does, and gives the picture of it the page is handed: the same one while only what the tiles show changes. */
export function showFrame(
  id: string,
  frame: EngineFrame,
  strokes?: true,
): FramePicture {
  useBrowserPictureStore.getState().setEnginePreview(id, {
    status: PreviewStatus.Ready,
    frame,
    ...(strokes === undefined ? {} : { strokes }),
  })
  const shown = useBrowserPictureStore.getState().enginePreviews[id]?.shown
  if (shown === undefined) throw new Error('The frame was not shown.')
  return { kind: PictureSourceKind.Frame, of: id, shown }
}
