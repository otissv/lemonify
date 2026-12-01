import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import {
  ClearPainting,
  HardnessSlider,
  PressureSwitch,
  SizeSlider,
  SpacingSlider,
  ToolHint,
  ToolSlider,
} from '@/features/painting/stroke-tool-options'
import { PERCENT } from '@/lib/numbers'
import { useUiStore } from '@/store/ui-store'

/** The smudge's settings in the Tool options tab: what it does, how far it drags colour, its shape, and clearing the layer's painting. */
export function SmudgeOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  const smudge = useUiStore((state) => state.smudge)
  const setSmudge = useUiStore((state) => state.setSmudge)

  return (
    <div className="flex flex-col gap-4">
      <ToolHint>
        Drags the colour under the brush along the stroke; the original image is
        kept.
      </ToolHint>
      <ToolSlider
        setting="strength"
        label="Strength"
        unit="%"
        min={1}
        max={PERCENT}
        value={smudge.strength}
        onChange={setSmudge}
      />
      <SizeSlider value={smudge.size} onChange={setSmudge} />
      <HardnessSlider value={smudge.hardness} onChange={setSmudge} />
      <SpacingSlider value={smudge.spacing} onChange={setSmudge} />
      <PressureSwitch checked={smudge.pressure} onChange={setSmudge} />
      <ClearPainting documentId={documentId} />
    </div>
  )
}
