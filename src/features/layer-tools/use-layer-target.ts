import { useMemo } from 'react'

import { layerTargetOf } from '@/features/layer-tools/layer-target'
import type { LayerTarget } from '@/features/layer-tools/layer-target'
import { useSelectedStep } from '@/features/layer-tools/use-selected-step'
import { useUiStore } from '@/store/ui-store'

/** What a document's layer tools work on: the selected step or its mask (painting decision 26), or undefined when nothing is selected. */
export function useLayerTarget(documentId: string): LayerTarget | undefined {
  const step = useSelectedStep(documentId)
  const maskPicked = useUiStore(
    (state) => state.maskPicked[documentId] ?? false,
  )
  const quickMask = useUiStore((state) => state.quickMask[documentId] ?? false)
  return useMemo(
    () => layerTargetOf(step, maskPicked, quickMask),
    [step, maskPicked, quickMask],
  )
}
