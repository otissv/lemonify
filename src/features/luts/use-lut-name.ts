import { useCallback, useEffect } from 'react'

import type { PipelineStep } from '@/features/pipeline/pipeline'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { definitionLutIds } from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import type { LutSummary } from '@/features/luts/lut.schema'
import { useLutStore } from '@/store/lut-store'
import type { LutState } from '@/store/lut-store'

function lutOf(
  { luts, standard }: Pick<LutState, 'luts' | 'standard'>,
  lutId: string | undefined,
): LutSummary | undefined {
  if (lutId === undefined) return undefined
  return (
    luts.find(({ id }) => id === lutId) ??
    standard.find(({ id }) => id === lutId)
  )
}

/** The name of the LUT a step looks the picture up in; undefined for any other step, and while the library is being read. */
export function useLutName(step: PipelineStep): string | undefined {
  const lutId = step.kind === PipelineStepKind.Lut ? step.lutId : undefined
  const load = useLutStore((state) => state.load)
  const loadStandard = useLutStore((state) => state.loadStandard)
  useEffect(() => {
    if (lutId === undefined) return
    void load()
    void loadStandard()
  }, [lutId, load, loadStandard])
  return useLutStore((state) => lutOf(state, lutId)?.name)
}

export type LutNames = (lutId: string) => string | undefined

/** The names of the LUTs a workflow's steps use, reading the library when it has any. */
export function useLutNames(
  workflow: Pick<WorkflowDefinition, 'pipeline'>,
): LutNames {
  const used = definitionLutIds(workflow).length > 0
  const load = useLutStore((state) => state.load)
  const loadStandard = useLutStore((state) => state.loadStandard)
  const luts = useLutStore((state) => state.luts)
  const standard = useLutStore((state) => state.standard)
  useEffect(() => {
    if (!used) return
    void load()
    void loadStandard()
  }, [used, load, loadStandard])
  return useCallback(
    (lutId: string) => lutOf({ luts, standard }, lutId)?.name,
    [luts, standard],
  )
}
