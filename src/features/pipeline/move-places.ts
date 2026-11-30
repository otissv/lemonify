import type { DocumentChange } from '@/features/pipeline/document-change'
import {
  findStep,
  isContainerStep,
  placementProblem,
  stepAncestors,
} from '@/features/pipeline/pipeline'
import type { ContainerStep, PipelineStep } from '@/features/pipeline/pipeline'
import { pipelineStepTitle } from '@/features/pipeline/step-problems'

type Steps = ReadonlyArray<PipelineStep>

export const TOP_PLACE_LABEL = 'Top of the pipeline'
const TOP_PLACE_KEY = 'top'
const PATH_SEPARATOR = ' › '

/**
 * A list a step can be moved into: the top of the pipeline, or a group or an
 * embedded document layer. `index` is where it goes in that list as the list
 * is once the step is taken out; `problem` is the core's reason when the list
 * cannot take it.
 */
export type MovePlace = {
  key: string
  label: string
  index: number
  parentId?: string
  problem?: string
}

type ListOwner = { container: ContainerStep; path: string[] }

function containersOutside(
  steps: Steps,
  movingId: string,
  path: string[],
  found: ListOwner[],
): void {
  for (const step of steps) {
    if (step.id === movingId || !isContainerStep(step)) continue
    const here = [...path, pipelineStepTitle(step)]
    found.push({ container: step, path: here })
    containersOutside(step.steps, movingId, here, found)
  }
}

/** Where the step goes in the list of `parentId`: just after the container it is leaving when that list holds it, otherwise at the end. */
function indexIn(
  pipeline: { steps: Steps },
  ancestors: ReadonlyArray<ContainerStep>,
  list: Steps,
  parentId: string | undefined,
): number {
  const holder =
    parentId === undefined
      ? 0
      : ancestors.findIndex(({ id }) => id === parentId) + 1
  if (parentId !== undefined && holder === 0) return list.length
  const leaving = ancestors[holder]
  if (leaving === undefined) return list.length
  const at = findStep(pipeline, leaving.id)?.index
  return at === undefined ? list.length : at + 1
}

function placeOf(
  pipeline: { steps: Steps },
  step: PipelineStep,
  ancestors: ReadonlyArray<ContainerStep>,
  owner: ListOwner | undefined,
): MovePlace {
  const parentId = owner?.container.id
  const list = owner === undefined ? pipeline.steps : owner.container.steps
  const problem = placementProblem(pipeline, step, parentId)
  return {
    key: parentId ?? TOP_PLACE_KEY,
    label:
      owner === undefined ? TOP_PLACE_LABEL : owner.path.join(PATH_SEPARATOR),
    index: indexIn(pipeline, ancestors, list, parentId),
    ...(parentId === undefined ? {} : { parentId }),
    ...(problem === undefined ? {} : { problem }),
  }
}

/**
 * Every list the step could be moved into, in pipeline order: the top, then
 * each group and embedded document layer at any depth. The list the step is
 * in now, the step itself and anything inside it are left out. Each place
 * says why the core would refuse it, if it would, using the same rule the
 * `move-step` change checks.
 */
export function movePlaces(
  pipeline: { steps: Steps },
  stepId: string,
): MovePlace[] {
  const found = findStep(pipeline, stepId)
  const ancestors = stepAncestors(pipeline, stepId)
  if (found === undefined || ancestors === undefined) return []
  const owners: ListOwner[] = []
  containersOutside(pipeline.steps, stepId, [], owners)
  const places: MovePlace[] = []
  if (found.parentId !== undefined) {
    places.push(placeOf(pipeline, found.step, ancestors, undefined))
  }
  for (const owner of owners) {
    if (owner.container.id === found.parentId) continue
    places.push(placeOf(pipeline, found.step, ancestors, owner))
  }
  return places
}

/** The change that moves the step to that place: the same `move-step` the Move earlier and Move later buttons and a drag make. */
export function moveToChange(stepId: string, place: MovePlace): DocumentChange {
  return {
    type: 'move-step',
    stepId,
    to: place.index,
    ...(place.parentId === undefined ? {} : { parentId: place.parentId }),
  }
}
