import { useCallback, useMemo } from 'react'

import { ColourSwatch, ColourRoot } from '@/features/colour/colour-control'
import {
  ChannelInput,
  ColourFields,
  ColourPreviews,
  HexInput,
  HueSlider,
  OpacityInput,
  OpacitySlider,
  SaturationBrightness,
  SwatchPicker,
} from '@/features/colour/colour-picker-parts'
import { formatHex, parseHex } from '@/features/colour/colour-value'
import type { Rgba } from '@/features/colour/colour-value'
import { PERCENT } from '@/lib/numbers'
import { useUiStore } from '@/store/ui-store'

/** The colour and opacity of the tint over what the mask hides (masks decision 25). */
export function MaskTintControl(): React.JSX.Element {
  const tint = useUiStore((state) => state.maskTint)
  const setMaskTint = useUiStore((state) => state.setMaskTint)
  const colour = useMemo((): Rgba | undefined => {
    const solid = parseHex(tint.colour)
    return solid && { ...solid, alpha: tint.opacity / PERCENT }
  }, [tint])
  const handleChange = useCallback(
    (next: Rgba): void => {
      setMaskTint({
        colour: formatHex({ ...next, alpha: 1 }),
        opacity: Math.round(next.alpha * PERCENT),
      })
    },
    [setMaskTint],
  )
  return (
    <ColourRoot colour={colour} onChange={handleChange}>
      <ColourSwatch label="Mask tint" className="size-5">
        <SwatchPicker>
          <SaturationBrightness />
          <HueSlider />
          <OpacitySlider />
          <ColourPreviews />
          <ColourFields>
            <HexInput />
            <OpacityInput />
            <ChannelInput channel="r" />
            <ChannelInput channel="g" />
            <ChannelInput channel="b" />
          </ColourFields>
        </SwatchPicker>
      </ColourSwatch>
    </ColourRoot>
  )
}
