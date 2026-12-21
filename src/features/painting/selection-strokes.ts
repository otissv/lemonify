import type { Stroke } from '@/features/painting/stroke'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'

/**
 * The stroke as painted under the layer's selection now (decision 41 of the
 * painting to-do): it keeps a copy of the selection, so it is drawn the same
 * however the selection changes after; with no selection it keeps none. Both
 * front doors make a stroke this way, and the `add-stroke` change refuses
 * any other.
 */
export function strokeUnderSelection<S extends Stroke>(
  stroke: S,
  layer: Pick<PixelLayerStep, 'selection'>,
): S {
  const made = { ...stroke }
  delete made.selection
  if (layer.selection !== undefined) made.selection = layer.selection
  return made
}
