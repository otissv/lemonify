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
import { MaskColourOptions } from '@/features/masks/mask-tool-options'
import {
  ClearPainting,
  StrokeShapeSettings,
} from '@/features/painting/stroke-tool-options'
import { useUiStore } from '@/store/ui-store'

interface PaintColourProps {
  /** The colour, as #rrggbb. */
  hex: string
  /** What the colour is for; "Colour" when it is the tool's one colour. */
  label?: string
  onChange: (changes: { colour: string }) => void
}

/** A tool's paint colour, as the colour control every colour uses: its swatch and picker, text box and eyedropper. A tool paints opaque colour, kept as #rrggbb, so its picker has no opacity and an opacity typed is dropped: the tool's Opacity slider sets that. It always has a colour, so it cannot be cleared. */
export function PaintColour({
  hex,
  label = 'Colour',
  onChange,
}: PaintColourProps): React.JSX.Element {
  const id = useId()
  const colour = useMemo((): Rgba | undefined => parseHex(hex), [hex])

  const handleChange = useCallback(
    (picked: Rgba): void => {
      onChange({ colour: toHex(picked) })
    },
    [onChange],
  )

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <ColourRoot colour={colour} onChange={handleChange}>
        <ColourSwatch label={label}>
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

/** The brush's settings in the Tool options tab: its colour and shape, and clearing the layer's painting; on a mask, the mask's greys and its shape. */
export function BrushOptions({
  documentId,
  target,
}: LayerToolOptionsProps): React.JSX.Element {
  const brush = useUiStore((state) => state.brush)
  const setBrush = useUiStore((state) => state.setBrush)

  if (target?.kind === 'mask')
    return (
      <div className="flex flex-col gap-4">
        <MaskColourOptions />
        <StrokeShapeSettings settings={brush} onChange={setBrush} />
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      <PaintColour hex={brush.colour} onChange={setBrush} />
      <StrokeShapeSettings settings={brush} onChange={setBrush} />
      <ClearPainting documentId={documentId} />
    </div>
  )
}
