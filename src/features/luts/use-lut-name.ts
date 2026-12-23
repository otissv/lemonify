import { useQueries, useQuery } from '@tanstack/react-query'
import type { UseQueryResult } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'

import type { LutSummary } from '@/features/luts/lut.schema'
import { lutQuery } from '@/features/luts/luts-queries'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { definitionLutIds } from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

/** The name of the LUT a step looks the picture up in; undefined for any other step, and while it is being asked for. */
export function useLutName(step: PipelineStep): string | undefined {
  const lutId = step.kind === PipelineStepKind.Lut ? step.lutId : undefined
  const { data } = useQuery({
    ...lutQuery(lutId ?? ''),
    enabled: lutId !== undefined,
  })
  return data?.name
}

export type LutNames = (lutId: string) => string | undefined

type NamesById = Readonly<Record<string, string | undefined>>

function namesOf(
  results: ReadonlyArray<UseQueryResult<LutSummary | null>>,
): NamesById {
  const names: Record<string, string> = {}
  for (const { data } of results) {
    if (data !== undefined && data !== null) names[data.id] = data.name
  }
  return names
}

/** The names of the LUTs a workflow's steps use. */
export function useLutNames({
  pipeline,
}: Pick<WorkflowDefinition, 'pipeline'>): LutNames {
  const queries = useMemo(
    () => [...new Set(definitionLutIds({ pipeline }))].map(lutQuery),
    [pipeline],
  )
  const names = useQueries({ queries, combine: namesOf })
  return useCallback((lutId) => names[lutId], [names])
}
