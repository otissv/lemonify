import { z } from 'zod'

import { KeyAccess } from '@/features/api-keys/api-key'

import {
  EDITED_KINDS,
  MOST_CHANGES,
  MOST_UNDOS,
} from '../../services/agent-edits-service.ts'
import { LOOK_KINDS } from '../../services/agent-pictures-service.ts'
import { defineTool } from '../agent-tool.ts'
import type { AgentTool } from '../agent-tool.ts'
import { idField } from './fields.ts'

const item = {
  kind: z.enum(EDITED_KINDS),
  id: idField('The document or workflow.'),
}

const lookAt = defineTool({
  name: 'look_at',
  title: 'Look at a picture',
  description:
    'Shows you a document, a workflow, a library image or a result, made small enough to see whole. Look after you edit, to check your work.',
  access: KeyAccess.Read,
  work: 'queue',
  input: z.object({
    kind: z.enum(LOOK_KINDS),
    id: idField('What to look at.'),
    stepId: idField(
      'For a document or workflow: the picture as this step leaves it.',
    ).optional(),
    imageId: idField(
      'For a workflow: the input image to show it with; the last one when left out.',
    ).optional(),
  }),
  async run({ actor, handlers, signal }, query) {
    const seen = await handlers.pictures.look({ actor, query, signal })
    const { data, mediaType, width, height, notes } = seen
    return {
      data: { width, height, ...notes },
      picture: { data, mediaType },
    }
  },
})

const describeEdits = defineTool({
  name: 'describe_edits',
  title: 'Describe edits',
  description:
    'Without names, lists every kind of change, step and editing tool there is. With names, gives the exact shape of each as JSON Schema. Ask before you use one with edit for the first time.',
  access: KeyAccess.Read,
  input: z.object({
    names: z
      .array(z.string())
      .default([])
      .describe('Such as ["add-step", "sharp", "modulate"].'),
  }),
  async run({ handlers }, query) {
    return { data: handlers.guide.describe({ query }) }
  },
})

const edit = defineTool({
  name: 'edit',
  title: 'Edit a document or workflow',
  description:
    'Makes changes in order, such as [{"type": "add-step", "step": {"kind": "sharp", "op": "blur", "options": {"sigma": 4}}}]. describe_edits gives the shape of each. A refused change stops there; those before it stay. New steps get ids, which the answer gives.',
  access: KeyAccess.Full,
  costOf: ({ changes }) => changes.length,
  input: z.object({
    ...item,
    revision: z
      .number()
      .int()
      .optional()
      .describe(
        'The revision you last saw; the edit is refused if the person changed it since.',
      ),
    changes: z
      .array(z.record(z.string(), z.unknown()))
      .min(1)
      .max(MOST_CHANGES),
  }),
  async run({ actor, handlers }, body) {
    return { data: await handlers.edits.edit({ actor, body }) }
  },
})

const times = z.number().int().min(1).max(MOST_UNDOS).default(1)

function historyTool(direction: 'undo' | 'redo', title: string): AgentTool {
  return defineTool({
    name: direction,
    title,
    description:
      direction === 'undo'
        ? 'Takes back the last edits of a document or workflow, whoever made them.'
        : 'Puts back edits that were undone last.',
    access: KeyAccess.Full,
    costOf: (input) => input.times,
    input: z.object({ ...item, times: times.describe('How many edits.') }),
    async run({ actor, handlers }, input) {
      const body = { ...input, direction }
      return { data: await handlers.edits.undo({ actor, body }) }
    },
  })
}

const rename = defineTool({
  name: 'rename',
  title: 'Rename a document or workflow',
  description: 'Gives a document or a workflow another name.',
  access: KeyAccess.Full,
  isRepeatable: true,
  input: z.object({ ...item, name: z.string().min(1) }),
  async run({ actor, handlers }, body) {
    return { data: await handlers.edits.rename({ actor, body }) }
  },
})

const listAiTools = defineTool({
  name: 'list_ai_tools',
  title: 'List AI tools',
  description:
    'Lists the AI tools and the models of each, for the settings of an ai step.',
  access: KeyAccess.Read,
  input: z.object({}),
  async run({ handlers }) {
    return { data: { tools: await handlers.aiTools.list() } }
  },
})

export const EDIT_TOOLS = [
  lookAt,
  describeEdits,
  edit,
  historyTool('undo', 'Undo edits'),
  historyTool('redo', 'Redo edits'),
  rename,
  listAiTools,
]
