import {
  RiBrushAiLine,
  RiCheckboxBlankFill,
  RiCheckboxBlankLine,
  RiFocus3Fill,
  RiFocus3Line,
  RiImageLine,
  RiLandscapeAiLine,
  RiSunCloudyLine,
  RiUserLine,
  RiUserSmileLine,
  RiContrastDropLine,
  RiCursorAiLine,
  RiMagicLine,
  RiPaletteLine,
} from '@remixicon/react'
import type { RemixiconComponentType } from '@remixicon/react'

/** The ways of starting a step's mask and of adding a part to one (masks decisions 20 and 26). */
export enum MaskAddWay {
  Reveal = 'mask-reveal',
  Hide = 'mask-hide',
  RemoveBackground = 'mask-remove-background',
  DepthMap = 'mask-depth-map',
  SkySelection = 'mask-sky-selection',
  PersonSelection = 'mask-person-selection',
  FaceSelection = 'mask-face-selection',
  ClickSelect = 'mask-click-select',
  ColourRange = 'mask-colour-range',
  Image = 'mask-image',
  SelectAndMask = 'mask-select-and-mask',
  RevealSelection = 'mask-reveal-selection',
  HideSelection = 'mask-hide-selection',
  FromTransparency = 'mask-from-transparency',
}

export interface MaskAddWayEntry {
  label: string
  Icon: RemixiconComponentType
}

export const MASK_ADD_WAYS: Readonly<Record<MaskAddWay, MaskAddWayEntry>> = {
  [MaskAddWay.Reveal]: { label: 'Add mask', Icon: RiCheckboxBlankLine },
  [MaskAddWay.Hide]: { label: 'Add hiding mask', Icon: RiCheckboxBlankFill },
  [MaskAddWay.RemoveBackground]: {
    label: 'Remove background',
    Icon: RiBrushAiLine,
  },
  [MaskAddWay.DepthMap]: { label: 'Depth map', Icon: RiLandscapeAiLine },
  [MaskAddWay.SkySelection]: {
    label: 'Sky selection',
    Icon: RiSunCloudyLine,
  },
  [MaskAddWay.PersonSelection]: {
    label: 'Person selection',
    Icon: RiUserLine,
  },
  [MaskAddWay.FaceSelection]: {
    label: 'Face selection',
    Icon: RiUserSmileLine,
  },
  [MaskAddWay.ClickSelect]: { label: 'Click to select', Icon: RiCursorAiLine },
  [MaskAddWay.ColourRange]: { label: 'Color Range', Icon: RiPaletteLine },
  [MaskAddWay.Image]: { label: 'Image', Icon: RiImageLine },
  [MaskAddWay.SelectAndMask]: { label: 'Select and Mask', Icon: RiMagicLine },
  [MaskAddWay.RevealSelection]: {
    label: 'Reveal selection',
    Icon: RiFocus3Line,
  },
  [MaskAddWay.HideSelection]: { label: 'Hide selection', Icon: RiFocus3Fill },
  [MaskAddWay.FromTransparency]: {
    label: 'From transparency',
    Icon: RiContrastDropLine,
  },
}

/** The ways that start a step's mask, replacing any it has, in the order the sidebar's mask menu lists them (masks decision 26). */
export const STARTER_WAYS: ReadonlyArray<MaskAddWay> = [
  MaskAddWay.Reveal,
  MaskAddWay.Hide,
  MaskAddWay.RevealSelection,
  MaskAddWay.HideSelection,
  MaskAddWay.FromTransparency,
]

/** The starters that read a pixel layer's selection or picture, so are offered on pixel layers only. */
export const PIXEL_STARTERS: ReadonlySet<MaskAddWay> = new Set([
  MaskAddWay.RevealSelection,
  MaskAddWay.HideSelection,
  MaskAddWay.FromTransparency,
])

export function isMaskAddWay(id: string): id is MaskAddWay {
  return Object.values<string>(MaskAddWay).includes(id)
}

/** The ways that add a part to a mask, each with settings of its own, in the order Add to mask lists them. */
export const PART_WAYS: ReadonlyArray<MaskAddWay> = [
  MaskAddWay.RemoveBackground,
  MaskAddWay.DepthMap,
  MaskAddWay.SkySelection,
  MaskAddWay.PersonSelection,
  MaskAddWay.FaceSelection,
  MaskAddWay.ClickSelect,
  MaskAddWay.ColourRange,
  MaskAddWay.Image,
  MaskAddWay.SelectAndMask,
]

/** The ways that read only the mask and the library, so a workflow's masks have them too. */
export const LIBRARY_WAYS: ReadonlyArray<MaskAddWay> = [
  MaskAddWay.Image,
  MaskAddWay.SelectAndMask,
]
