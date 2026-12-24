// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  EDITING_OP_NAMES,
  PipelineStepSchema,
} from '@/features/pipeline/pipeline'
import { WorkflowChangeSchema } from '@/features/workflows/workflow-change'

import { AgentGuideService } from './agent-guide-service.ts'

const guide = new AgentGuideService()
/** Only the Edit history and the command line make these. */
const LEFT_OUT = [
  'convert-step',
  'replace',
  'restore-layer',
  'restore-step',
  'set-painting',
  'set-portrait-depth',
]
const LARGEST_ANSWER = 20_000

const list = () => {
  const { changes = {}, steps = {}, tools = [] } = guide.describe()
  return { changes: Object.keys(changes), steps: Object.keys(steps), tools }
}

describe('the editing guide', () => {
  it('has a line for every kind of change and step there is', () => {
    const { changes, steps, tools } = list()
    const types = [...(WorkflowChangeSchema._zod.propValues.type ?? [])]
    expect([...changes, ...LEFT_OUT].sort()).toEqual(types.map(String).sort())
    const kinds = [...(PipelineStepSchema._zod.propValues.kind ?? [])]
    expect([...steps].sort()).toEqual(kinds.map(String).sort())
    expect(tools).toEqual(EDITING_OP_NAMES)
  })

  it('describes each of them, in an answer short enough to read', () => {
    const { changes, steps, tools } = list()
    for (const name of [...changes, ...steps, ...tools]) {
      const { schemas } = guide.describe({ names: [name] })
      expect(schemas?.[name], name).toBeDefined()
      expect(JSON.stringify(schemas).length, name).toBeLessThan(LARGEST_ANSWER)
    }
  })

  it('gives the shape of a change with its fields, and leaves a step in it to its own question', () => {
    const { schemas } = guide.describe({
      names: ['set-enabled', 'add-step', 'group'],
    })
    expect(schemas?.['set-enabled']).toMatchObject({
      properties: { stepId: { type: 'string' }, enabled: { type: 'boolean' } },
    })
    expect(schemas?.['add-step']).toMatchObject({
      properties: { step: { description: expect.stringContaining('kind') } },
    })
    expect(schemas?.group).toMatchObject({
      properties: { steps: { items: { type: 'object' } } },
    })
  })

  it('says so of a name there is nothing by, and of the ones only the history uses', () => {
    for (const name of ['nope', 'jpeg', ...LEFT_OUT]) {
      expect(() => guide.describe({ names: [name] })).toThrow(name)
    }
  })
})
