/** The scale an upscale starts at when none is chosen. */
export const DEFAULT_UPSCALE_SCALE = 2

/** The scale to use when none is chosen: 2× when the model offers it, otherwise its smallest scale. Has no Node imports, so the website can use it too. */
export function defaultUpscaleScale(scales: ReadonlyArray<number>): number {
  return scales.includes(DEFAULT_UPSCALE_SCALE)
    ? DEFAULT_UPSCALE_SCALE
    : Math.min(...scales)
}
