import {
  BrightnessInput,
  ChannelInput,
  ColourFields,
  ColourPreviews,
  HexInput,
  HueInput,
  HueSlider,
  OpacityInput,
  OpacitySlider,
  SaturationBrightness,
  SaturationInput,
  SwatchPicker,
} from '@/features/colour/colour-picker-parts'

/**
 * The whole colour picker, for a colour control's swatch, in the manner of a
 * graphics editor: a saturation and brightness area, hue and opacity
 * sliders, the new colour beside the current one, and hex, RGB and HSB
 * fields. A picker that needs fewer parts arranges them itself.
 */
export function ColourPicker(): React.JSX.Element {
  return (
    <SwatchPicker>
      <SaturationBrightness />
      <HueSlider />
      <OpacitySlider />
      <ColourPreviews />
      <ColourFields>
        <HexInput />
        <OpacityInput />
        <ChannelInput channel="r" />
        <HueInput />
        <ChannelInput channel="g" />
        <SaturationInput />
        <ChannelInput channel="b" />
        <BrightnessInput />
      </ColourFields>
    </SwatchPicker>
  )
}
