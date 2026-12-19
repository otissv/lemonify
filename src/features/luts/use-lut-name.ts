import { useCallback, useEffect } from 'react'

import type { PipelineStep } from '@/features/pipeline/pipeline'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { definitionLutIds } from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import { useLutStore } from '@/store/lut-store'

/** The name of the LUT a step looks the picture up in; undefined for any other step, and while the library is being read. */
export function useLutName(step: PipelineStep): string | undefined {
  const lutId = step.kind === PipelineStepKind.Lut ? step.lutId : undefined
  const load = useLutStore((state) => state.load)
  useEffect(() => {
    if (lutId !== undefined) void load()
  }, [lutId, load])
  return useLutStore((state) => state.luts.find(({ id }) => id === lutId)?.name)
}

export type LutNames = (lutId: string) => string | undefined

/** The names of the LUTs a workflow's steps use, reading the library when it has any. */
export function useLutNames(
  workflow: Pick<WorkflowDefinition, 'pipeline'>,
): LutNames {
  const used = definitionLutIds(workflow).length > 0
  const load = useLutStore((state) => state.load)
  const luts = useLutStore((state) => state.luts)
  useEffect(() => {
    if (used) void load()
  }, [used, load])
  return useCallback(
    (lutId: string) => luts.find(({ id }) => id === lutId)?.name,
    [luts],
  )
}
