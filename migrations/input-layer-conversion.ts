import { randomUUID } from 'node:crypto'

import { z } from 'zod'

/**
 * How stored workflows are given their input layer (input layer to-do,
 * decision 8, existing workflows and runs). This works on the JSON as it was
 * stored, with shapes of its own, so it stays right however the app's schemas
 * change later.
 */

const INPUT_LAYER = 'input-layer'
const IMAGE_LAYER = 'image-layer'
const CONTAINERS: ReadonlySet<string> = new Set(['group', 'embedded-document'])

/** The placement a new layer starts with, as the app had it when this was written. */
const DEFAULT_PLACEMENT = {
  opacity: 100,
  blend: 'normal',
  fit: 'inside',
  scale: 100,
  rotation: 0,
  anchor: 'centre',
  x: 0,
  y: 0,
} as const

const StoredStepSchema = z.looseObject({
  id: z.string(),
  kind: z.string(),
  enabled: z.boolean(),
})
type StoredStep = z.output<typeof StoredStepSchema>

const StoredDefinitionSchema = z.looseObject({
  pipeline: z.looseObject({ steps: z.array(StoredStepSchema) }),
  inputs: z.array(z.string()),
})
export type StoredDefinition = z.output<typeof StoredDefinitionSchema>

function childrenOf(step: StoredStep): StoredStep[] | undefined {
  if (!CONTAINERS.has(step.kind)) return undefined
  return z.array(StoredStepSchema).parse(step.steps)
}

function hasKind(steps: ReadonlyArray<StoredStep>, kind: string): boolean {
  return steps.some(
    (step) => step.kind === kind || hasKind(childrenOf(step) ?? [], kind),
  )
}

/** The first image layer that counts as on: its own switch on and every container around it on. */
function firstImageLayerOn(
  steps: ReadonlyArray<StoredStep>,
): StoredStep | undefined {
  for (const step of steps) {
    if (!step.enabled) continue
    if (step.kind === IMAGE_LAYER) return step
    const found = firstImageLayerOn(childrenOf(step) ?? [])
    if (found !== undefined) return found
  }
  return undefined
}

function mapSteps(
  steps: ReadonlyArray<StoredStep>,
  change: (step: StoredStep) => StoredStep,
): StoredStep[] {
  return steps.map((step) => {
    const children = childrenOf(step)
    const changed = change(step)
    return children === undefined
      ? changed
      : { ...changed, steps: mapSteps(children, change) }
  })
}

function withSteps(
  definition: StoredDefinition,
  steps: StoredStep[],
): StoredDefinition {
  return { ...definition, pipeline: { ...definition.pipeline, steps } }
}

/**
 * The definition with an input layer: its first image layer that is on
 * becomes it, keeping its id, name and placement, and that layer's image
 * becomes the input image when the workflow had none; with no such layer an
 * empty input layer goes first. One that has an input layer already is
 * returned as it is.
 */
export function definitionWithInputLayer(stored: unknown): StoredDefinition {
  const definition = StoredDefinitionSchema.parse(stored)
  const { steps } = definition.pipeline
  if (hasKind(steps, INPUT_LAYER)) return definition
  const slot = firstImageLayerOn(steps)
  if (slot === undefined) {
    const input = {
      id: randomUUID(),
      kind: INPUT_LAYER,
      enabled: true,
      ...DEFAULT_PLACEMENT,
    }
    return withSteps(definition, [input, ...steps])
  }
  const { sourceId, ...layer } = slot
  const image = z.string().optional().parse(sourceId)
  const converted = mapSteps(steps, (step) =>
    step.id === slot.id ? { ...layer, kind: INPUT_LAYER } : step,
  )
  const inputs =
    definition.inputs.length === 0 && image !== undefined
      ? [image]
      : definition.inputs
  return { ...withSteps(definition, converted), inputs }
}

/** The definition as it was before the input layer: each input layer an empty image layer. */
export function definitionWithoutInputLayer(stored: unknown): StoredDefinition {
  const definition = StoredDefinitionSchema.parse(stored)
  return withSteps(
    definition,
    mapSteps(definition.pipeline.steps, (step) =>
      step.kind === INPUT_LAYER ? { ...step, kind: IMAGE_LAYER } : step,
    ),
  )
}

const StoredUsedSchema = z.looseObject({
  workflows: z.record(z.string(), z.unknown()),
})

/** A run's snapshot of what its layers use, with every workflow in it converted. */
export function usedWith(
  stored: unknown,
  convert: (definition: unknown) => StoredDefinition,
): z.output<typeof StoredUsedSchema> {
  const used = StoredUsedSchema.parse(stored)
  const workflows: Record<string, StoredDefinition> = {}
  for (const [id, definition] of Object.entries(used.workflows)) {
    workflows[id] = convert(definition)
  }
  return { ...used, workflows }
}
