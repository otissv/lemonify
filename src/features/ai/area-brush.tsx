import { useCallback } from 'react'

import { Button } from '@/components/ui/button'
import { ToolSlider } from '@/features/painting/stroke-tool-options'
import {
  MAX_AREA_BRUSH_SIZE,
  MIN_AREA_BRUSH_SIZE,
  usePaintedAreaStore,
} from '@/store/painted-area-store'

/** The largest size the slider offers; a larger one can be typed. */
const SLIDER_MAX_SIZE = 500

/** The shared area brush's size, and buttons that take back the last stroke and clear them all (AI tools decisions 18 and 104). */
export function AreaBrush({
  documentId,
}: {
  documentId: string
}): React.JSX.Element {
  const brushSize = usePaintedAreaStore((state) => state.brushSize)
  const setBrushSize = usePaintedAreaStore((state) => state.setBrushSize)
  const count = usePaintedAreaStore(
    (state) => state.areas[documentId]?.strokes.length ?? 0,
  )
  const undo = usePaintedAreaStore((state) => state.undo)
  const clear = usePaintedAreaStore((state) => state.clear)
  const handleSize = useCallback(
    ({ size }: Partial<Record<'size', number>>): void => {
      if (size !== undefined) setBrushSize(size)
    },
    [setBrushSize],
  )
  const handleUndo = useCallback(
    (): void => undo(documentId),
    [undo, documentId],
  )
  const handleClear = useCallback(
    (): void => clear(documentId),
    [clear, documentId],
  )
  return (
    <>
      <ToolSlider
        setting="size"
        label="Size"
        unit="px"
        min={MIN_AREA_BRUSH_SIZE}
        max={SLIDER_MAX_SIZE}
        typedMax={MAX_AREA_BRUSH_SIZE}
        value={brushSize}
        onChange={handleSize}
      />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={count === 0}
          onClick={handleUndo}
        >
          Undo
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={count === 0}
          onClick={handleClear}
        >
          Clear
        </Button>
      </div>
    </>
  )
}
