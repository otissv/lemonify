// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import type { Actor } from '../domain/actor.ts'
import { ErrorKind } from '../errors.ts'
import { ApiHarness } from '../testing/api-harness.ts'
import { MOST_CHANGES } from './agent-edits-service.ts'
import type { AgentServices } from './agent-services.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }

let services: AgentServices
let id: string

beforeEach(async () => {
  services = (await ApiHarness.start(new Set())).forAgents
  const made = await services.documents.make(ANN, {
    canvas: { width: 40, height: 30 },
    name: 'Poster',
  })
  id = made.id
})

const blur = (more: object = {}) => ({
  type: 'add-step',
  step: { kind: 'sharp', op: 'blur', options: { sigma: 2 }, enabled: true },
  ...more,
})
const edit = (changes: unknown[], more: object = {}) =>
  services.edits.edit(ANN, { kind: 'document', id, changes, ...more })
const stepIds = async (): Promise<string[]> => {
  const { pipeline } = await services.documents.get(ANN, id)
  return pipeline.steps.map((step) => step.id)
}

describe('edits by agents', () => {
  it('makes several changes in order, giving new steps an id and a place at the top', async () => {
    const edited = await edit([blur(), blur(), blur({ index: 0 })])
    const [first, second, third] = edited.newStepIds ?? []
    expect(await stepIds()).toEqual([third, first, second])
    expect(edited).toMatchObject({ made: 3, name: 'Poster', canUndo: true })
  })

  it('gives the steps of a new group their ids too, and adds to the top of a group', async () => {
    const { newStepIds: [groupId = '', childId = ''] = [] } = await edit([
      {
        type: 'add-step',
        step: {
          kind: 'group',
          name: 'Look',
          enabled: true,
          steps: [blur().step],
        },
      },
    ])
    const { newStepIds: [added] = [] } = await edit([
      blur({ parentId: groupId }),
    ])
    const { pipeline } = await services.documents.get(ANN, id)
    const [group] = pipeline.steps
    expect(
      group?.kind === 'group' && group.steps.map((step) => step.id),
    ).toEqual([childId, added])
  })

  it('keeps the changes made before one that is refused, and says which it was', async () => {
    const refused = edit([blur(), { type: 'remove-step', stepId: 'none' }])
    await expect(refused).rejects.toThrow(
      /^Change 2 of 2 was refused: .* The 1 before it was made; the revision is now \d+\.$/,
    )
    expect(await stepIds()).toHaveLength(1)
    await expect(
      edit([{ type: 'remove-step', stepId: 'none' }, blur()]),
    ).rejects.toThrow('No change was made.')
    expect(await stepIds()).toHaveLength(1)
  })

  it('is refused when the item changed since the revision the agent saw', async () => {
    const { revision } = await services.documents.get(ANN, id)
    await edit([blur()])
    await expect(edit([blur()], { revision })).rejects.toMatchObject({
      kind: ErrorKind.Conflict,
    })
    expect(await stepIds()).toHaveLength(1)
  })

  it('takes a list of changes that is neither empty nor too long', async () => {
    await expect(edit([])).rejects.toThrow('Give at least one change.')
    await expect(
      edit(Array.from({ length: MOST_CHANGES + 1 }, () => blur())),
    ).rejects.toThrow(`Give at most ${MOST_CHANGES} changes at a time.`)
  })

  it('undoes and redoes several edits, as many as there are', async () => {
    await edit([blur(), blur(), blur()])
    const undone = await services.edits.undo(ANN, {
      kind: 'document',
      id,
      direction: 'undo',
      times: 2,
    })
    expect(undone).toMatchObject({ made: 2, canUndo: true, canRedo: true })
    expect(await stepIds()).toHaveLength(1)
    const redone = await services.edits.undo(ANN, {
      kind: 'document',
      id,
      direction: 'redo',
      times: 50,
    })
    expect(redone).toMatchObject({ made: 2, canRedo: false })
    expect(await stepIds()).toHaveLength(3)
  })

  it('renames, and edits workflows the same way', async () => {
    const workflow = await services.workflows.make(ANN, { name: 'Resize' })
    const item = { kind: 'workflow', id: workflow.id }
    await services.edits.edit(ANN, { ...item, changes: [blur()] })
    expect(
      await services.edits.rename(ANN, { ...item, name: 'Blur all' }),
    ).toEqual({ id: workflow.id, name: 'Blur all' })
    const after = await services.workflows.get(ANN, workflow.id)
    expect(JSON.stringify(after.pipeline)).toContain('"blur"')
  })

  it('reaches only the person’s own things', async () => {
    const input = { kind: 'document', id }
    for (const attempt of [
      services.edits.edit(BOB, { ...input, changes: [blur()] }),
      services.edits.undo(BOB, { ...input, direction: 'undo' }),
      services.edits.rename(BOB, { ...input, name: 'Mine' }),
    ]) {
      await expect(attempt).rejects.toMatchObject({ kind: ErrorKind.NotFound })
    }
  })
})
