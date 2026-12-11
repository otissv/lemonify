import { z } from 'zod'

import {
  maskSourceIds,
  renamedSelection,
  stepsSourceIds,
  withMaskSourceIds,
} from '@/features/masks/mask'
import {
  isLayerStep,
  isPixelLayer,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import {
  PipelineStepKind,
  isContainerStep,
  isGroupMember,
} from '@/features/pipeline/pipeline'
import type {
  LeafStep,
  Pipeline,
  PipelineStep,
} from '@/features/pipeline/pipeline'

const IdSchema = z.string().min(1)
const OperandSchema = z.object({ operand: IdSchema })
const JoinSchema = z.object({
  images: z.union([IdSchema, z.array(IdSchema)]),
})
const LayersSchema = z.object({
  images: z.array(z.looseObject({ input: z.unknown() })),
})

function layerIds(options: Record<string, unknown>): string[] {
  const layers = LayersSchema.safeParse(options)
  if (!layers.success) return []
  const ids: string[] = []
  for (const layer of layers.data.images) {
    const input = IdSchema.safeParse(layer.input)
    if (input.success) ids.push(input.data)
  }
  return ids
}

/**
 * The Source ids a step reads: the images a layer owns, or the
 * second images of a boolean operand, joined channels or composite layers
 * (composite only in workflows: a document uses layers instead).
 * Images are always Sources of the same User, never paths.
 */
export function stepOperandSourceIds(step: PipelineStep): string[] {
  const own = step.mask === undefined ? [] : maskSourceIds(step.mask)
  return [...new Set([...own, ...workSourceIds(step)])]
}

/** The Source ids of what a step does, apart from its own mask. */
function workSourceIds(step: PipelineStep): string[] {
  if (isContainerStep(step)) return step.steps.flatMap(stepOperandSourceIds)
  if (isLayerStep(step))
    return [...layerKind(step).sourceIds(step), ...paintingSourceIds(step)]
  if (step.kind === PipelineStepKind.PortraitFocus)
    return step.depth === undefined ? [] : [step.depth.sourceId]
  if (step.kind !== PipelineStepKind.Sharp) return []
  if (step.op === 'boolean') {
    const operand = OperandSchema.safeParse(step.options)
    return operand.success ? [operand.data.operand] : []
  }
  if (step.op === 'joinChannel') {
    const join = JoinSchema.safeParse(step.options)
    if (!join.success) return []
    return typeof join.data.images === 'string'
      ? [join.data.images]
      : join.data.images
  }
  if (step.op === 'composite') return layerIds(step.options)
  return []
}

/** The library images a pixel layer reads besides its own: those its painting's strokes read (masks decisions 15 and 16), and those of the masks loaded in its selection (decision 16). */
function paintingSourceIds(step: PipelineStep): ReadonlyArray<string> {
  if (!isPixelLayer(step)) return []
  return [
    ...(step.painting?.sources ?? []),
    ...stepsSourceIds(step.selection?.steps ?? []),
  ]
}

/** Every distinct Source a Pipeline uses, in order of first use, including those of steps that are off and steps in groups. */
export function pipelineOperandSourceIds(pipeline: Pipeline): string[] {
  const ids = new Set<string>()
  for (const step of pipeline.steps) {
    for (const id of stepOperandSourceIds(step)) ids.add(id)
  }
  return [...ids]
}

type SourceIds = ReadonlyMap<string, string>

function mapped(id: string, ids: SourceIds): string {
  const next = ids.get(id)
  if (next === undefined)
    throw new RangeError(`The image "${id}" is not known.`)
  return next
}

function remapOptions(
  step: Extract<LeafStep, { kind: typeof PipelineStepKind.Sharp }>,
  ids: SourceIds,
): Record<string, unknown> {
  const { options } = step
  if (step.op === 'boolean') {
    const operand = OperandSchema.safeParse(options)
    return operand.success
      ? { ...options, operand: mapped(operand.data.operand, ids) }
      : options
  }
  if (step.op === 'joinChannel') {
    const join = JoinSchema.safeParse(options)
    if (!join.success) return options
    const { images } = join.data
    return {
      ...options,
      images:
        typeof images === 'string'
          ? mapped(images, ids)
          : images.map((id) => mapped(id, ids)),
    }
  }
  return options
}

/** The same step with every Source id it names replaced by its entry in `ids`. */
export function remapStepSources(step: LeafStep, ids: SourceIds): LeafStep {
  return withOwnMaskRenamed(remapWork(step, ids), ids)
}

/** The step with the library images of its own mask renamed by `ids`. */
function withOwnMaskRenamed<Step extends PipelineStep>(
  step: Step,
  ids: SourceIds,
): Step {
  if (step.mask === undefined) return step
  if (step.kind === PipelineStepKind.MaskLayer)
    return { ...step, mask: withMaskSourceIds(step.mask, ids) }
  return {
    ...step,
    mask: { ...step.mask, ...withMaskSourceIds(step.mask, ids) },
  }
}

function remapWork(step: LeafStep, ids: SourceIds): LeafStep {
  if (isLayerStep(step)) {
    const renamed = layerKind(step).withSourceIds(step, ids)
    if (!isPixelLayer(renamed)) return renamed
    const selected =
      renamed.selection === undefined
        ? renamed
        : { ...renamed, selection: renamedSelection(renamed.selection, ids) }
    if (selected.painting?.sources === undefined) return selected
    const sources = selected.painting.sources.map((id) => mapped(id, ids))
    return { ...selected, painting: { ...selected.painting, sources } }
  }
  if (step.kind === PipelineStepKind.PortraitFocus) {
    if (step.depth === undefined) return step
    return {
      ...step,
      depth: { ...step.depth, sourceId: mapped(step.depth.sourceId, ids) },
    }
  }
  if (step.kind !== PipelineStepKind.Sharp) return step
  return { ...step, options: remapOptions(step, ids) as typeof step.options }
}

/**
 * The same Pipeline with every Source id replaced by its entry in `ids`, for
 * a Pipeline moved to another place where the images have other ids. Throws a
 * RangeError naming an image that has no entry.
 */
export function remapPipelineSources(
  pipeline: Pipeline,
  ids: SourceIds,
): Pipeline {
  return { ...pipeline, steps: remapSteps(pipeline.steps, ids) }
}

function remapSteps(
  steps: ReadonlyArray<PipelineStep>,
  ids: SourceIds,
): PipelineStep[] {
  return steps.map((step): PipelineStep => {
    if (step.kind === PipelineStepKind.Group) {
      return withOwnMaskRenamed(
        { ...step, steps: remapSteps(step.steps, ids).filter(isGroupMember) },
        ids,
      )
    }
    if (step.kind === PipelineStepKind.EmbeddedDocument) {
      return withOwnMaskRenamed(
        { ...step, steps: remapSteps(step.steps, ids) },
        ids,
      )
    }
    return remapStepSources(step, ids)
  })
}
