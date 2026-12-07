import type { MaskStep } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { PERCENT } from '@/lib/numbers'

/** What a mask layer is called until it is renamed. */
export const MASK_LAYER_LABEL = 'Mask layer'

const SHAPE_NAMES = {
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  lasso: 'Lasso',
  area: 'Magic wand area',
  mask: 'Loaded mask',
} as const

const GRADIENT_NAMES = {
  linear: 'Linear gradient',
  radial: 'Radial gradient',
} as const
const CHANNEL_NAMES = {
  brightness: 'Image brightness',
  alpha: 'Image transparency',
} as const

function joined(
  name: string,
  { mode, strength }: { mode: SelectionMode; strength: number },
): string {
  const parts = [name]
  if (mode !== 'add') parts.push(mode)
  if (strength !== PERCENT) parts.push(`${strength}%`)
  return parts.join(' · ')
}

/** "Rectangle · subtract · 40%" or "Feather 3 px": what one step of a mask does. */
export function maskStepLabel(step: MaskStep): string {
  switch (step.op) {
    case 'shape':
      return joined(SHAPE_NAMES[step.shape.kind], step)
    case 'gradient':
      return joined(GRADIENT_NAMES[step.gradient.type], step)
    case 'image':
      return joined(CHANNEL_NAMES[step.image.channel], step)
    case 'painting':
      return 'Painting'
    case 'invert':
      return 'Invert'
    case 'feather':
      return `Feather ${step.radius} px`
    case 'smooth':
      return `Smooth ${step.radius} px`
    case 'contrast':
      return `Contrast ${step.amount}%`
    case 'shift-edge':
      return `Shift edge ${step.by > 0 ? '+' : ''}${step.by}%`
    case 'grow':
      return step.by > 0 ? `Grow ${step.by} px` : `Shrink ${-step.by} px`
    case 'blur':
      return `Blur ${step.radius} px`
    case 'levels':
      return 'Levels'
    case 'curves':
      return 'Curves'
  }
}

/** A short line saying how a mask is made: how many steps, and its density when below 100%. */
export function maskSummary(mask: Mask): string {
  const count = mask.steps.length
  const steps =
    count === 0
      ? 'Hides everything'
      : count === 1
        ? '1 mask step'
        : `${count} mask steps`
  return mask.density === PERCENT
    ? steps
    : `${steps} · density ${mask.density}%`
}
