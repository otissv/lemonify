import { useCallback, useId, useMemo } from 'react'

import { Label } from '@/components/ui/label'
import {
  ColourEyedropper,
  ColourRoot,
  ColourSwatch,
  ColourText,
} from '@/features/colour/colour-control'
import {
  BrightnessInput,
  ChannelInput,
  ColourFields,
  ColourPreviews,
  HexInput,
  HueInput,
  HueSlider,
  SaturationBrightness,
  SaturationInput,
  SwatchPicker,
} from '@/features/colour/colour-picker-parts'
import { parseHex, toHex } from '@/features/colour/colour-value'
import type { Rgba } from '@/features/colour/colour-value'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import {
  ClearPainting,
  StrokeShapeSettings,
} from '@/features/painting/stroke-tool-options'
import { useUiStore } from '@/store/ui-store'

/** The paint colour, as the colour control every colour uses: its swatch and picker, text box and eyedropper. The brush paints opaque colour, kept as #rrggbb, so its picker has no opacity and an opacity typed is dropped: the brush's Opacity slider sets that. It always has a colour, so it cannot be cleared. */
function BrushColour(): React.JSX.Element {
  const id = useId()
  const hex = useUiStore((state) => state.brush.colour)
  const setBrush = useUiStore((state) => state.setBrush)
  const colour = useMemo((): Rgba | undefined => parseHex(hex), [hex])

  const handleChange = useCallback(
    (picked: Rgba): void => {
      setBrush({ colour: toHex(picked) })
    },
    [setBrush],
  )

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Colour</Label>
      <ColourRoot colour={colour} onChange={handleChange}>
        <ColourSwatch label="Colour">
          <SwatchPicker>
            <SaturationBrightness />
            <HueSlider />
            <ColourPreviews />
            <ColourFields>
              <HexInput />
              <HueInput />
              <ChannelInput channel="r" />
              <SaturationInput />
              <ChannelInput channel="g" />
              <BrightnessInput />
              <ChannelInput channel="b" />
            </ColourFields>
          </SwatchPicker>
        </ColourSwatch>
        <ColourText id={id} />
        <ColourEyedropper />
      </ColourRoot>
    </div>
  )
}

/** The brush's settings in the Tool options tab: its colour and shape, and clearing the layer's painting. */
export function BrushOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  const brush = useUiStore((state) => state.brush)
  const setBrush = useUiStore((state) => state.setBrush)

  return (
    <div className="flex flex-col gap-4">
      <BrushColour />
      <StrokeShapeSettings settings={brush} onChange={setBrush} />
      <ClearPainting documentId={documentId} />
    </div>
  )
}
