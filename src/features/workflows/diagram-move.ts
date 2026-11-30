import type { DocumentChange } from '@/features/pipeline/document-change'
import { findStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import type { DropTarget } from '@/features/workflows/diagram-drop'

/**
 * The `move-step` change a drop on the diagram makes (decision 2, one
 * change), or nothing when the core refuses that place or the step is gone.
 * The target counts the list with the step still in it; the change counts it
 * as `applyChange` does, once the step has left its list.
 */
export function dropMoveChange(
  pipeline: { steps: ReadonlyArray<PipelineStep> },
  stepId: string,
  target: DropTarget,
): DocumentChange | undefined {
  if (target.problem !== undefined) return undefined
  const found = findStep(pipeline, stepId)
  if (found === undefined) return undefined
  const sameList = found.parentId === target.parentId
  const to =
    sameList && found.index < target.slot ? target.slot - 1 : target.slot
  return {
    type: 'move-step',
    stepId,
    to,
    ...(target.parentId === undefined ? {} : { parentId: target.parentId }),
  }
}
