import { AI_TOOLS } from '@/features/ai/ai-tools'
import { maskToolOfImage } from '@/features/ai/mask-tool-images'
import type { Mask, MaskImage, MaskStep } from '@/features/masks/mask'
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
/** The file name of a library image, from its id. */
export type ImageNameOf = (sourceId: string) => string

/** An image part is named after its image, or after the AI tool whose result it is. */
function imageName(image: MaskImage, nameOf: ImageNameOf): string {
  const name = nameOf(image.sourceId)
  const tool = maskToolOfImage(name)
  if (tool !== undefined) return AI_TOOLS[tool].label
  return image.channel === 'alpha' ? `${name} · transparency` : name
}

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
export function maskStepLabel(step: MaskStep, nameOf: ImageNameOf): string {
  switch (step.op) {
    case 'shape':
      return joined(SHAPE_NAMES[step.shape.kind], step)
    case 'gradient':
      return joined(GRADIENT_NAMES[step.gradient.type], step)
    case 'image':
      return joined(imageName(step.image, nameOf), step)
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
