import { useCallback } from 'react'

import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { PaintColour } from '@/features/painting/brush-options'
import { MAX_BUCKET_TOLERANCE } from '@/features/painting/stroke'
import {
  ClearPainting,
  ToolHint,
  ToolSlider,
  ToolSwitch,
} from '@/features/painting/stroke-tool-options'
import { useUiStore } from '@/store/ui-store'

const PERCENT = 100

/** The paint bucket's settings in the Tool options tab (decision 35 of the painting to-do): its colour, opacity, tolerance and whether only joined pixels are filled, and clearing the layer's painting. */
export function BucketOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  const settings = useUiStore((state) => state.bucket)
  const setBucket = useUiStore((state) => state.setBucket)
  const handleContiguous = useCallback(
    (contiguous: boolean): void => {
      setBucket({ contiguous })
    },
    [setBucket],
  )
  return (
    <div className="flex flex-col gap-4">
      <ToolHint>
        Click to fill the area of similar colour around the point, found from
        the layer's own pixels.
      </ToolHint>
      <PaintColour hex={settings.colour} onChange={setBucket} />
      <ToolSlider
        setting="tolerance"
        label="Tolerance"
        unit=""
        min={0}
        max={MAX_BUCKET_TOLERANCE}
        value={settings.tolerance}
        onChange={setBucket}
      />
      <ToolSwitch
        label="Contiguous"
        checked={settings.contiguous}
        onCheckedChange={handleContiguous}
      />
      <ToolSlider
        setting="opacity"
        label="Opacity"
        unit="%"
        min={1}
        max={PERCENT}
        value={settings.opacity}
        onChange={setBucket}
      />
      <ClearPainting documentId={documentId} />
    </div>
  )
}
