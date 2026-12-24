import { z } from 'zod'

import {
  EDITING_OP_NAMES,
  GroupMemberSchema,
  PipelineStepSchema,
  ContainerStepSchema,
} from '@/features/pipeline/pipeline'
import { WorkflowChangeSchema } from '@/features/workflows/workflow-change'
import { sharpOpSchema } from '@/lib/images/sharp/ops'

import { NotFoundError } from '../errors.ts'
import { checkedInput } from './checked-input.ts'

const MOST_DESCRIBED = 10
const BAD_QUESTION = 'Name up to 10 things from the list to have described.'

const questionSchema = z.strictObject({
  names: z.array(z.string().min(1)).max(MOST_DESCRIBED).default([]),
})

/** Changes only the Edit history or the command line makes, which an agent has no use for. */
const NOT_FOR_AGENTS: ReadonlySet<string> = new Set([
  'restore-step',
  'restore-layer',
  'set-painting',
  'set-portrait-depth',
  'replace',
  'convert-step',
])

/** What each change is for. A test fails when one has no line here. */
const CHANGES: Readonly<Record<string, string>> = {
  'add-step':
    'Adds a step. The id may be left out, and the index to add it at the top.',
  'remove-step': 'Removes a step.',
  'move-step':
    'Moves a step to another place in its list, or into or out of a group.',
  'group-steps':
    'Wraps neighbouring steps in a group or an embedded document layer.',
  ungroup: 'Takes the steps out of a group.',
  'set-options':
    'Sets the options of a sharp step; see the tool by its own name.',
  'set-settings': 'Sets the model and settings of an AI step.',
  'set-portrait-focus': 'Sets the focus and blur of a portrait-focus step.',
  'set-lut': 'Sets the LUT of a lut step.',
  'set-layer': 'Sets a layer’s opacity, blend, fit, place, scale and rotation.',
  'set-fill': 'Sets the gradient or colour of a fill layer.',
  'set-embedded': 'Makes a group an embedded document layer, or one a group.',
  'set-image': 'Gives a layer another library image, or none.',
  'set-enabled': 'Switches a step on or off.',
  'set-blend':
    'Sets how a filter or colour step blends with the picture below.',
  'set-canvas': 'Sets the size and background of the canvas.',
  'reset-step': 'Puts a step back as a new one of its kind starts.',
  'add-stroke': 'Paints one stroke on a pixel layer. Documents only.',
  'add-mask-stroke': 'Paints one stroke on a step’s mask. Documents only.',
  'mask-from-selection': 'Makes a mask from what is selected on a pixel layer.',
  'set-masks': 'Moves or copies a mask from one step to another.',
  'clear-painting': 'Takes a pixel layer’s painting away.',
  'set-selection': 'Sets what is selected on a pixel layer.',
  'set-mask': 'Gives a step a mask, or takes it away.',
  'set-clipped': 'Clips a step to the step below it.',
  'rename-step': 'Renames a step.',
  'set-inputs': 'Sets the library images a workflow runs on. Workflows only.',
  'set-output':
    'Sets the format, sizes and names of what a run makes. Workflows only.',
  'set-canvas-size':
    'Whether the canvas takes each image’s size. Workflows only.',
}

const STEPS: Readonly<Record<string, string>> = {
  sharp: 'An edit by one of the tools listed below, named by its op.',
  ai: 'Upscale, denoise, face restoration, colourise, deblur or low light. Its models come from list_ai_tools, and run_ai_step has to run it before its result shows.',
  'mask-layer': 'Hides what is below it where its mask is black.',
  'portrait-focus':
    'Blurs by depth, like a camera with a wide lens. run_ai_step works the depth out.',
  lut: 'A colour look from a LUT; find_luts lists them.',
  'pixel-layer': 'A library image placed on the canvas.',
  'input-layer':
    'Where a workflow puts each image it runs on. A workflow has one.',
  'document-layer': 'Another document’s picture, kept up to date.',
  'workflow-layer': 'An image as another workflow makes it, kept up to date.',
  'gradient-layer': 'A gradient over the canvas.',
  'colour-layer': 'One colour over the canvas.',
  group: 'Steps that are switched and moved together.',
  'embedded-document':
    'A picture of its own inside this one, placed like a layer.',
}

export type EditGuide = {
  /** What an edit can be, by name, with what it does. */
  changes?: Record<string, string>
  steps?: Record<string, string>
  tools?: readonly string[]
  /** The JSON Schema of each thing asked about. */
  schemas?: Record<string, unknown>
}

type Described = z.ZodType & {
  _zod: { propValues?: Record<string, Set<unknown> | undefined> }
}

const NESTED: ReadonlySet<unknown> = new Set([
  PipelineStepSchema,
  GroupMemberSchema,
  ContainerStepSchema,
])
const nestedStep = z
  .record(z.string(), z.unknown())
  .describe('A step; ask about it by its kind, such as pixel-layer or sharp.')

/** The same object with any step inside it left to a question of its own: the shape of every step would be too long to read. */
function withoutNested(schema: z.ZodType): z.ZodType {
  if (!(schema instanceof z.ZodObject)) return schema
  const shape: Record<string, z.ZodType> = {}
  for (const [key, field] of Object.entries<z.ZodType>(schema.shape)) {
    const isList = field instanceof z.ZodArray && NESTED.has(field.element)
    if (isList) shape[key] = z.array(nestedStep)
    else shape[key] = NESTED.has(field) ? nestedStep : field
  }
  return z.strictObject(shape)
}

function jsonSchemaOf(schema: z.ZodType): unknown {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(withoutNested(schema), {
    io: 'input',
    unrepresentable: 'any',
    // A shape used in several places is given once.
    reused: 'ref',
  })
  return rest
}

/** Files each option of a union under the value that tells it from the others. */
function file(
  into: Map<string, z.ZodType>,
  options: ReadonlyArray<z.ZodType>,
  key: string,
): void {
  for (const option of options as ReadonlyArray<Described>) {
    for (const name of option._zod.propValues?.[key] ?? []) {
      if (typeof name === 'string') into.set(name, option)
    }
  }
}

function describedThings(): Map<string, z.ZodType> {
  const things = new Map<string, z.ZodType>()
  file(things, WorkflowChangeSchema.options, 'type')
  file(things, PipelineStepSchema.options, 'kind')
  file(things, sharpOpSchema.options, 'op')
  for (const name of NOT_FOR_AGENTS) things.delete(name)
  for (const name of things.keys()) {
    const isKnown =
      name in CHANGES || name in STEPS || EDITING_OP_NAMES.includes(name)
    if (!isKnown) things.delete(name)
  }
  return things
}

/** Tells agents what an edit can be: the kinds of change and step, and the exact shape of each (decision 18 of the API design). */
export class AgentGuideService {
  #things: Map<string, z.ZodType> | undefined

  /** Everything there is by name, or the shape of each thing named. */
  describe(input: unknown = {}): EditGuide {
    const { names } = checkedInput(questionSchema, input, BAD_QUESTION)
    if (names.length === 0) {
      return { changes: CHANGES, steps: STEPS, tools: EDITING_OP_NAMES }
    }
    this.#things ??= describedThings()
    const schemas: Record<string, unknown> = {}
    for (const name of new Set(names)) {
      const schema = this.#things.get(name)
      if (schema === undefined) {
        throw new NotFoundError(
          `There is no change, step or tool called ${name}.`,
        )
      }
      schemas[name] = jsonSchemaOf(schema)
    }
    return { schemas }
  }
}
