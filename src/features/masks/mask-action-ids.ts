/** The ids of the keys that change a mask's greys (masks decision 10), saved under these names, so they never change once shipped. */
export const MASK_ACTIONS = {
  swapColours: 'mask.swapColours',
  resetColours: 'mask.resetColours',
  /** Shows the mask being edited alone, or back tinted over the picture (masks section 6). */
  showAlone: 'mask.showAlone',
} as const
