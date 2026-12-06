import { DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { ClipMenuItem } from '@/features/documents/clip-menu-item'
import { StepMenu } from '@/features/documents/step-menu'
import { UsedLayerItems } from '@/features/documents/used-layer-items'
import { isLayerStep, layerKind } from '@/features/pipeline/layer-kinds'
import type { LayerNames } from '@/features/pipeline/layer-kinds'
import { movePlaces } from '@/features/pipeline/move-places'
import type { MovePlace } from '@/features/pipeline/move-places'
import { findStep } from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'
import {
  reorderStep,
  setStepClipped,
} from '@/features/pipeline/pipeline-actions'
import { pipelineStepTitle } from '@/features/pipeline/step-problems'
import { MoveToItems } from '@/features/tools/move-to'

interface StepRowMenuProps {
  documentId: string
  pipeline: Pipeline
  step: PipelineStep
  names: LayerNames
}

/** The ⋯ menu of a step's or container's row in the sidebar: Move to… another list, a clipping mask on the step below (masks decision 14), and for a document or workflow layer, opening or converting it. Nothing when it has none of these. */
export function StepRowMenu({
  documentId,
  pipeline,
  step,
  names,
}: StepRowMenuProps): React.JSX.Element | null {
  const places = movePlaces(pipeline, step.id)
  const used = isLayerStep(step) ? layerKind(step).uses(step) : undefined
  const clipped = step.clipped === true
  const clippable = clipped || (findStep(pipeline, step.id)?.index ?? 0) > 0
  if (places.length === 0 && used === undefined && !clippable) return null

  function handleMoveTo(place: MovePlace): void {
    reorderStep(documentId, step.id, place.index, place.parentId)
  }

  function handleClip(next: boolean): void {
    setStepClipped(documentId, step.id, next)
  }

  return (
    <StepMenu label={pipelineStepTitle(step)}>
      {places.length > 0 && (
        <MoveToItems places={places} onChoose={handleMoveTo} />
      )}
      {places.length > 0 && clippable && <DropdownMenuSeparator />}
      {clippable && <ClipMenuItem clipped={clipped} onChange={handleClip} />}
      {(places.length > 0 || clippable) && used !== undefined && (
        <DropdownMenuSeparator />
      )}
      {used !== undefined && (
        <UsedLayerItems
          itemId={documentId}
          stepId={step.id}
          item={used}
          names={names}
        />
      )}
    </StepMenu>
  )
}
