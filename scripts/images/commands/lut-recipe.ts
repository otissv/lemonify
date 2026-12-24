import { z } from 'zod'

import { LutInput } from '../../../src/features/luts/lut-lookup.ts'
import { recipePipeline } from '../../../src/features/luts/recipe-change.ts'
import type { DocumentChange } from '../../../src/features/pipeline/document-change.ts'
import { isContainerStep } from '../../../src/features/pipeline/pipeline.ts'
import type { Pipeline } from '../../../src/features/pipeline/pipeline.ts'
import { resetChangeFor } from '../../../src/features/pipeline/step-reset.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { defineAppCommand } from '../app-command.ts'
import type { AppCommandContext } from '../app-command.ts'
import {
  groupChange,
  lutChange,
  newStep,
  placesIn,
  requireStep,
  setChange,
} from './document-step.ts'

const id = z.string().min(1)
const json = z.record(z.string(), z.json())
const place = z.coerce.number().int().nonnegative()
const JSON_VALUE = 'JSON: inline, @file.json, or - for stdin'
const UNDONE = 'The LUT itself stays as it is, and `lut undo` takes it back.'

type RecipeContext = AppCommandContext<{ lutId: string }>

/** Applies one change to the person's recipe of the LUT as it is now and prints the result. */
async function change(
  { app, actor, options: { lutId } }: RecipeContext,
  build: (current: { pipeline: Pipeline }) => DocumentChange,
) {
  const { revision, steps } = await app.recipes.get(actor, lutId)
  const recipe = await app.recipes.change(actor, lutId, {
    revision,
    change: build({ pipeline: recipePipeline(steps) }),
  })
  return { recipe }
}

export const lutEditCommand = defineAppCommand({
  name: 'lut edit',
  summary: 'Open the recipe of a LUT',
  synopsis: '<lutId>',
  help: `Prints your recipe of the LUT, the colour steps it is edited with, each with the
id the \`lut step\` commands take. A LUT you have not edited starts from the LUT
itself, as one LUT step, and steps added above it change it. Any LUT can be
edited, a standard one too, which has a recipe of its own for each user.
Editing a recipe leaves the LUT as it is.`,
  shape: { lutId: id },
  positionals: ['lutId'],
  async run({ app, actor, options }) {
    return { recipe: await app.recipes.get(actor, options.lutId) }
  },
})

export const lutUndoCommand = defineAppCommand({
  name: 'lut undo',
  summary: 'Undo the last change to a LUT’s recipe',
  synopsis: '<lutId>',
  help: 'Undoes the last change in the recipe’s Edit history, if any, and prints the recipe.',
  shape: { lutId: id },
  positionals: ['lutId'],
  async run({ app, actor, options: { lutId } }) {
    const { revision } = await app.recipes.get(actor, lutId)
    return { recipe: await app.recipes.undo(actor, lutId, { revision }) }
  },
})

export const lutRedoCommand = defineAppCommand({
  name: 'lut redo',
  summary: 'Redo a change to a LUT’s recipe that was undone',
  synopsis: '<lutId>',
  help: 'Redoes the change that was undone last, if any, and prints the recipe.',
  shape: { lutId: id },
  positionals: ['lutId'],
  async run({ app, actor, options: { lutId } }) {
    const { revision } = await app.recipes.get(actor, lutId)
    return { recipe: await app.recipes.redo(actor, lutId, { revision }) }
  },
})

export const lutStepAddCommand = defineAppCommand({
  name: 'lut step add',
  summary: 'Add a colour step or a LUT to a LUT’s recipe',
  synopsis:
    '<lutId> (--op <name> [--options <json>] | --lut <lutId> [--lut-input <srgb|linear>]) [--blend <json>] [--index <n>] [--into <stepId>]',
  help: `Adds a step to the end of the recipe, or at --index. A recipe holds only what a
LUT can: steps that change each colour by itself (negate, linear, recomb,
threshold, greyscale, gamma, tint, modulate) and other LUTs, without masks.
${UNDONE}

Options:
  --op <name>          A colour operation, e.g. modulate
  --options <json>     The operation's options (${JSON_VALUE})
  --lut <lutId>        Add a LUT step using this library LUT
  --lut-input <space>  The colour space that LUT expects: srgb or linear
  --blend <json>       Blend of the step: mode and opacity (${JSON_VALUE})
  --index <n>          Where to put the step (default: the end)
  --into <stepId>      Put the step inside this group (the index counts inside it)`,
  shape: {
    lutId: id,
    op: id.optional(),
    options: json.optional(),
    lut: id.optional(),
    lutInput: z.enum(LutInput).optional(),
    blend: json.optional(),
    index: place.optional(),
    into: id.optional(),
  },
  positionals: ['lutId'],
  flags: {
    op: { type: 'string' },
    options: { type: 'string', json: true },
    lut: { type: 'string' },
    'lut-input': { type: 'string' },
    blend: { type: 'string', json: true },
    index: { type: 'string' },
    into: { type: 'string' },
  },
  async run(context) {
    const { op, options, lut, lutInput, blend, index, into } = context.options
    if ((op === undefined) === (lut === undefined)) {
      throw new ValidationError('Give one of --op or --lut.')
    }
    if (options !== undefined && op === undefined) {
      throw new ValidationError('--options goes with --op.')
    }
    if (lutInput !== undefined && lut === undefined) {
      throw new ValidationError('--lut-input goes with --lut.')
    }
    const step = newStep({
      op,
      options,
      blend,
      ...(lut === undefined ? {} : { lut: { lutId: lut, input: lutInput } }),
    })
    return change(context, (current) => ({
      type: 'add-step',
      step,
      index: index ?? placesIn(current, into),
      ...(into === undefined ? {} : { parentId: into }),
    }))
  },
})

export const lutStepSetCommand = defineAppCommand({
  name: 'lut step set',
  summary: 'Replace the options, blend or LUT of a step of a LUT’s recipe',
  synopsis:
    '<lutId> <stepId> (--options <json> | --blend <json> | [--lut <lutId> | --no-lut] [--lut-input <srgb|linear>])',
  help: `Changes one step of the recipe. ${UNDONE}

Options:
  --options <json>     New options for a colour operation (${JSON_VALUE})
  --blend <json>       New blend: mode and opacity (${JSON_VALUE})
  --lut <lutId>        The library LUT a LUT step uses
  --no-lut             Take the LUT away from a LUT step
  --lut-input <space>  The colour space a LUT step's LUT expects: srgb or linear`,
  shape: {
    lutId: id,
    stepId: id,
    options: json.optional(),
    blend: json.optional(),
    lut: id.optional(),
    noLut: z.boolean().default(false),
    lutInput: z.enum(LutInput).optional(),
  },
  positionals: ['lutId', 'stepId'],
  flags: {
    options: { type: 'string', json: true },
    blend: { type: 'string', json: true },
    lut: { type: 'string' },
    'no-lut': { type: 'boolean' },
    'lut-input': { type: 'string' },
  },
  async run(context) {
    const { stepId, options, blend, lut, noLut, lutInput } = context.options
    if (options !== undefined && blend !== undefined) {
      throw new ValidationError('Give --options or --blend, not both.')
    }
    return change(context, (current) => {
      const step = requireStep(current, stepId)
      if (isContainerStep(step)) {
        throw new ValidationError(
          'A group has nothing to set. Rename it, switch it on or off, or change the steps in it.',
        )
      }
      if (lut !== undefined || noLut || lutInput !== undefined) {
        return lutChange(step, { lut, noLut, lutInput, options, blend })
      }
      return setChange(step, {
        options,
        blend,
        settings: undefined,
        source: undefined,
        embeddedDocument: undefined,
      })
    })
  },
})

export const lutStepRemoveCommand = defineAppCommand({
  name: 'lut step remove',
  summary: 'Remove a step from a LUT’s recipe',
  synopsis: '<lutId> <stepId>',
  help: `Removes the step. ${UNDONE}`,
  shape: { lutId: id, stepId: id },
  positionals: ['lutId', 'stepId'],
  run: (context) =>
    change(context, () => ({
      type: 'remove-step',
      stepId: context.options.stepId,
    })),
})

export const lutStepMoveCommand = defineAppCommand({
  name: 'lut step move',
  summary: 'Move a step to another place in a LUT’s recipe',
  synopsis: '<lutId> <stepId> <to> [--into <stepId>]',
  help: `Moves the step so it sits at position <to>, counting from 0. With --into the
position counts inside that group; without it the step goes to the top level.
${UNDONE}

Options:
  --into <stepId>      Move the step into this group`,
  shape: { lutId: id, stepId: id, to: place, into: id.optional() },
  positionals: ['lutId', 'stepId', 'to'],
  flags: { into: { type: 'string' } },
  run: (context) => {
    const { stepId, to, into } = context.options
    return change(context, () => ({
      type: 'move-step',
      stepId,
      to,
      ...(into === undefined ? {} : { parentId: into }),
    }))
  },
})

export const lutStepGroupCommand = defineAppCommand({
  name: 'lut step group',
  summary: 'Put steps of a LUT’s recipe together in a group',
  synopsis: '<lutId> <stepIds> [--name <name>]',
  help: `Groups the steps, <stepIds> being their ids separated by commas. They must be
next to each other in one list. The group has its own switch, which turns every
step in it off. ${UNDONE}

Options:
  --name <name>        Name the group`,
  shape: { lutId: id, stepIds: id, name: z.string().optional() },
  positionals: ['lutId', 'stepIds'],
  flags: { name: { type: 'string' } },
  run: (context) =>
    change(context, (current) =>
      groupChange(current, context.options.stepIds, context.options.name),
    ),
})

export const lutStepUngroupCommand = defineAppCommand({
  name: 'lut step ungroup',
  summary: 'Take the steps out of a group in a LUT’s recipe',
  synopsis: '<lutId> <groupId>',
  help: `Removes the group and leaves its steps where it was. ${UNDONE}`,
  shape: { lutId: id, groupId: id },
  positionals: ['lutId', 'groupId'],
  run: (context) =>
    change(context, () => ({
      type: 'ungroup',
      stepId: context.options.groupId,
    })),
})

export const lutStepRenameCommand = defineAppCommand({
  name: 'lut step rename',
  summary: 'Give a step of a LUT’s recipe a name, or take its name away',
  synopsis: '<lutId> <stepId> [<name>]',
  help: `Names the step. Leave <name> out to go back to the operation's own name.
${UNDONE}`,
  shape: { lutId: id, stepId: id, name: z.string().default('') },
  positionals: ['lutId', 'stepId', 'name'],
  run: (context) => {
    const { stepId, name } = context.options
    return change(context, () => ({ type: 'rename-step', stepId, name }))
  },
})

export const lutStepResetCommand = defineAppCommand({
  name: 'lut step reset',
  summary: 'Put a step of a LUT’s recipe back as a new one starts',
  synopsis: '<lutId> <stepId>',
  help: `Gives the step the options a new one of its kind starts with, and no blend. Its
name and whether it is on are kept. ${UNDONE}`,
  shape: { lutId: id, stepId: id },
  positionals: ['lutId', 'stepId'],
  run: (context) =>
    change(context, (current) =>
      resetChangeFor(requireStep(current, context.options.stepId), {}),
    ),
})

function enabling(name: string, enabled: boolean) {
  const verb = enabled ? 'Switch on' : 'Switch off'
  return defineAppCommand({
    name,
    summary: `${verb} a step of a LUT’s recipe`,
    synopsis: '<lutId> <stepId>',
    help: `${verb} a step. A step that is off stays in the recipe but is not applied.
${UNDONE}`,
    shape: { lutId: id, stepId: id },
    positionals: ['lutId', 'stepId'],
    run: (context) =>
      change(context, () => ({
        type: 'set-enabled',
        stepId: context.options.stepId,
        enabled,
      })),
  })
}

export const lutStepEnableCommand = enabling('lut step enable', true)
export const lutStepDisableCommand = enabling('lut step disable', false)
