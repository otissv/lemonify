import { RunState } from '@/features/workflows/workflow-run'
import { EMPTY_SNAPSHOT } from '@/features/workflows/used-snapshot'
import { describe, expect, it } from 'vitest'

import type { WorkflowHistoryPatch } from '@/features/workflows/workflow-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { CanvasSize, createWorkflow } from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

import { ConflictError, NotFoundError, ValidationError } from '../../errors.ts'
import type { SourceDao } from '../source-dao.ts'
import { MISSING_WORKFLOW_IMAGE_MESSAGE } from '../workflow-dao.ts'
import type {
  NewWorkflowRun,
  RecordedWorkflowChange,
  WorkflowDao,
  WorkflowRecord,
} from '../workflow-dao.ts'

export type WorkflowFixture = {
  dao: WorkflowDao
  /** The images the workflows use, in the same store. */
  sources: SourceDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-01-02T00:00:00.000Z'
const T2 = '2026-01-03T00:00:00.000Z'

function definitionOf(name = 'Test'): WorkflowDefinition {
  const { pipeline, inputs, output, canvasSize } = createWorkflow(name)
  return { pipeline, inputs, output, canvasSize }
}

export function workflow(
  overrides: Partial<WorkflowRecord> = {},
): WorkflowRecord {
  return {
    id: 'wf-1',
    ownerId: 'ann',
    // No two of a person's workflows have the same name.
    name: overrides.id === undefined ? 'Resize' : `Resize ${overrides.id}`,
    definition: definitionOf(),
    revision: 0,
    detailsRevision: 0,
    historyCursor: 0,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  }
}

const PATCH: WorkflowHistoryPatch = {
  forward: { type: 'set-inputs', sourceIds: ['a'] },
  inverse: { type: 'set-inputs', sourceIds: [] },
}

function withInputs(inputs: string[]): WorkflowDefinition {
  return { ...definitionOf(), inputs }
}

function recorded(
  overrides: Partial<RecordedWorkflowChange> = {},
): RecordedWorkflowChange {
  return {
    id: 'wf-1',
    expectedRevision: 0,
    definition: withInputs(['a']),
    patch: PATCH,
    maxEntries: 100,
    now: T1,
    ...overrides,
  }
}

export function run(overrides: Partial<NewWorkflowRun> = {}): NewWorkflowRun {
  return {
    id: 'run-1',
    workflowId: 'wf-1',
    ownerId: 'ann',
    definition: definitionOf(),
    used: EMPTY_SNAPSHOT,
    state: RunState.Running,
    createdAt: T0,
    finishedAt: null,
    ...overrides,
  }
}

/** The images the definitions here name, all Ann's. */
const IMAGE_IDS = ['a', 'x', 'src-1']

async function prepare(
  create: () => Promise<WorkflowFixture>,
): Promise<WorkflowFixture> {
  const fixture = await create()
  await fixture.seedUser('ann')
  await fixture.seedUser('bob')
  for (const id of IMAGE_IDS) {
    await fixture.sources.insert({
      id,
      ownerId: 'ann',
      contentHash: `hash-${id}`,
      fileName: `${id}.png`,
      mediaType: 'image/png',
      bytes: 100,
      width: 10,
      height: 20,
      createdAt: T0,
    })
  }
  return fixture
}

function drawing(sourceId: string): WorkflowDefinition {
  const definition = definitionOf()
  return {
    ...definition,
    pipeline: {
      ...definition.pipeline,
      steps: [...definition.pipeline.steps, createPixelLayerStep(sourceId)],
    },
  }
}

function ids(workflows: ReadonlyArray<WorkflowRecord>): string[] {
  const found: string[] = []
  for (const { id } of workflows) found.push(id)
  return found
}

export function workflowDaoContract(
  implementation: string,
  create: () => Promise<WorkflowFixture>,
): void {
  describe(`WorkflowDao contract: ${implementation}`, () => {
    it('stores a Workflow and finds it by id', async () => {
      const { dao, close } = await prepare(create)
      const saved = workflow()
      await dao.insert(saved)
      expect(await dao.findById('wf-1')).toEqual(saved)
      expect(await dao.findById('missing')).toBeNull()
      await close()
    })

    it('lists a User’s Workflows, most recently changed first', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow({ id: 'old', updatedAt: T0 }))
      await dao.insert(workflow({ id: 'new', updatedAt: T2 }))
      await dao.insert(workflow({ id: 'mid', updatedAt: T1 }))
      await dao.insert(workflow({ id: 'bobs', ownerId: 'bob' }))
      const ids = (await dao.listByOwner('ann')).map(({ id }) => id)
      expect(ids).toEqual(['new', 'mid', 'old'])
      await close()
    })

    it('starts with nothing to undo', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      expect((await dao.findById('wf-1'))?.historyCursor).toBe(0)
      expect(await dao.findEntry('wf-1', 0)).toBeNull()
      await close()
    })

    it('records a change: the definition, the entry at the cursor, a higher revision', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      const next = withInputs(['src-1'])
      const saved = await dao.applyChange(recorded({ definition: next }))
      expect(saved).toMatchObject({
        revision: 1,
        historyCursor: 1,
        updatedAt: T1,
        createdAt: T0,
        name: 'Resize',
      })
      expect(saved.definition).toEqual(next)
      expect(await dao.findById('wf-1')).toEqual(saved)
      expect(await dao.findEntry('wf-1', 0)).toEqual({
        workflowId: 'wf-1',
        position: 0,
        patch: PATCH,
        createdAt: T1,
      })
      await close()
    })

    it('drops the undone entries when a new change is made', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      await dao.applyChange(recorded())
      await dao.applyChange(recorded({ expectedRevision: 1 }))
      await dao.moveCursor({
        id: 'wf-1',
        expectedRevision: 2,
        definition: definitionOf(),
        cursor: 1,
        now: T2,
      })
      await dao.applyChange(recorded({ expectedRevision: 3 }))
      expect((await dao.findById('wf-1'))?.historyCursor).toBe(2)
      expect(await dao.findEntry('wf-1', 0)).not.toBeNull()
      expect(await dao.findEntry('wf-1', 1)).not.toBeNull()
      expect(await dao.findEntry('wf-1', 2)).toBeNull()
      await close()
    })

    it('lists the entries in a range of positions, in order', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      for (let revision = 0; revision < 3; revision += 1) {
        await dao.applyChange(recorded({ expectedRevision: revision }))
      }
      const listed = await dao.listEntries('wf-1', -1, 2)
      expect(listed.map(({ position }) => position)).toEqual([0, 1])
      expect(listed[0]).toEqual({
        workflowId: 'wf-1',
        position: 0,
        patch: PATCH,
        createdAt: T1,
      })
      expect(await dao.listEntries('wf-1', 3, 9)).toEqual([])
      await close()
    })

    it('keeps only the newest entries', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      for (let revision = 0; revision < 3; revision += 1) {
        await dao.applyChange(
          recorded({ expectedRevision: revision, maxEntries: 2 }),
        )
      }
      expect(await dao.findEntry('wf-1', 0)).toBeNull()
      expect(await dao.findEntry('wf-1', 1)).not.toBeNull()
      expect(await dao.findEntry('wf-1', 2)).not.toBeNull()
      await close()
    })

    it('moves the cursor with the definition an undo or redo made', async () => {
      const { dao, close } = await prepare(create)
      const original = definitionOf()
      await dao.insert(workflow({ definition: original }))
      await dao.applyChange(recorded({ definition: withInputs(['a']) }))
      const moved = await dao.moveCursor({
        id: 'wf-1',
        expectedRevision: 1,
        definition: original,
        cursor: 0,
        now: T2,
      })
      expect(moved).toMatchObject({
        revision: 2,
        historyCursor: 0,
        updatedAt: T2,
      })
      expect(moved.definition).toEqual(original)
      expect(await dao.findEntry('wf-1', 0)).not.toBeNull()
      await close()
    })

    it('refuses a change or a move over a newer revision, and says when it is gone', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      await dao.applyChange(recorded({ definition: withInputs(['a']) }))
      await expect(dao.applyChange(recorded())).rejects.toBeInstanceOf(
        ConflictError,
      )
      await expect(
        dao.moveCursor({
          id: 'wf-1',
          expectedRevision: 0,
          definition: definitionOf(),
          cursor: 0,
          now: T2,
        }),
      ).rejects.toBeInstanceOf(ConflictError)
      await expect(
        dao.applyChange(recorded({ id: 'missing' })),
      ).rejects.toBeInstanceOf(NotFoundError)
      expect((await dao.findById('wf-1'))?.historyCursor).toBe(1)
      await close()
    })

    it('renames on the details revision it names, touching nothing else', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      await dao.applyChange(recorded())
      const change = {
        id: 'wf-1',
        ownerId: 'ann',
        expectedRevision: 0,
        name: 'Flip',
        now: T2,
      }
      expect(await dao.updateDetails(change)).toEqual({
        id: 'wf-1',
        name: 'Flip',
        revision: 1,
        detailsRevision: 1,
        updatedAt: T2,
      })
      expect(await dao.findById('wf-1')).toMatchObject({
        name: 'Flip',
        revision: 1,
        detailsRevision: 1,
        historyCursor: 1,
      })
      await expect(dao.updateDetails(change)).rejects.toMatchObject({
        code: 'out_of_date',
        field: 'detailsRevision',
      })
      for (const other of [{ id: 'missing' }, { ownerId: 'bob' }]) {
        await expect(
          dao.updateDetails({ ...change, ...other }),
        ).rejects.toBeInstanceOf(NotFoundError)
      }
      await close()
    })

    it('refuses a name another of the User’s Workflows has, in any case', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow({ id: 'wf-1', name: 'Flip' }))
      await dao.insert(workflow({ id: 'wf-2', name: 'Scale' }))
      const taken = { code: 'name_in_use', field: 'name' }
      await expect(
        dao.insert(workflow({ id: 'wf-3', name: 'FLIP' })),
      ).rejects.toMatchObject(taken)
      expect(await dao.findById('wf-3')).toBeNull()
      const rename = { ownerId: 'ann', expectedRevision: 0, now: T1 }
      await expect(
        dao.updateDetails({ ...rename, id: 'wf-2', name: 'flip' }),
      ).rejects.toMatchObject(taken)
      expect(await dao.findById('wf-2')).toMatchObject({
        name: 'Scale',
        detailsRevision: 0,
      })
      await dao.updateDetails({ ...rename, id: 'wf-1', name: 'fLIP' })
      await dao.insert(workflow({ id: 'bobs', ownerId: 'bob', name: 'Flip' }))
      expect((await dao.listNames('ann')).sort()).toEqual(['Scale', 'fLIP'])
      await close()
    })

    it.each([
      ['changed', ['b', 'c', 'a']],
      ['newest', ['c', 'b', 'a']],
      ['name', ['c', 'a', 'b']],
    ] as const)('gives the list a page at a time, by %s', async (sort, all) => {
      const { dao, close } = await prepare(create)
      const rows = [
        { id: 'a', name: 'flip', createdAt: T0, updatedAt: T0 },
        { id: 'b', name: 'Scale', createdAt: T1, updatedAt: T2 },
        { id: 'c', name: 'Blur', createdAt: T2, updatedAt: T1 },
      ]
      for (const row of rows) await dao.insert(workflow(row))
      await dao.insert(workflow({ id: 'bobs', ownerId: 'bob' }))
      const view = { search: '', sort }
      const descending = sort !== 'name'
      const first = await dao.listPage('ann', view, { limit: 2, descending })
      expect(first.map(({ summary }) => summary.id)).toEqual(all.slice(0, 2))
      const last = first.at(-1)
      if (last === undefined) throw new Error('The page is empty.')
      const rest = await dao.listPage('ann', view, {
        limit: 2,
        descending,
        from: {
          position: { key: last.key, id: last.summary.id },
          backwards: false,
        },
      })
      expect(rest.map(({ summary }) => summary.id)).toEqual(all.slice(2))
      await close()
    })

    it('searches the list by name, taking every character as it is', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow({ id: 'a', name: 'Scale 50%' }))
      await dao.insert(workflow({ id: 'b', name: 'Scale 500' }))
      const found = await dao.listPage(
        'ann',
        { search: 'scale 50%', sort: 'name' },
        { limit: 5, descending: false },
      )
      expect(found).toEqual([
        {
          key: 'scale 50%',
          summary: {
            id: 'a',
            name: 'Scale 50%',
            revision: 0,
            detailsRevision: 0,
            updatedAt: T0,
          },
        },
      ])
      await close()
    })

    it('deletes the history with the Workflow', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      await dao.applyChange(recorded())
      await dao.delete('wf-1')
      expect(await dao.findEntry('wf-1', 0)).toBeNull()
      await close()
    })

    it('stores runs with their own copy of the definition, canvas size included', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      const made = run()
      const started = { ...made, number: 1 }
      expect(await dao.insertRun(made)).toEqual(started)
      await dao.applyChange(recorded({ definition: withInputs(['x']) }))
      expect(await dao.findRun('run-1')).toEqual(started)
      expect(await dao.findRun('missing')).toBeNull()
      await dao.insertRun(
        run({
          id: 'run-2',
          definition: { ...definitionOf(), canvasSize: CanvasSize.Fixed },
        }),
      )
      expect((await dao.findRun('run-2'))?.definition.canvasSize).toBe(
        CanvasSize.Fixed,
      )
      await close()
    })

    it('lists runs a page at a time, of one Workflow or all, by the Workflow’s name', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow({ id: 'wf-1', name: 'Flip' }))
      await dao.insert(workflow({ id: 'wf-2', name: 'Scale' }))
      await dao.insertRun(run({ id: 'a', workflowId: 'wf-1', createdAt: T0 }))
      await dao.insertRun(run({ id: 'b', workflowId: 'wf-2', createdAt: T1 }))
      await dao.insertRun(run({ id: 'c', workflowId: 'wf-1', createdAt: T2 }))
      await dao.insertRun(run({ id: 'd', workflowId: null, createdAt: T0 }))
      await dao.insertRun(run({ id: 'bobs', ownerId: 'bob', workflowId: null }))
      const newest = { limit: 9, descending: true }
      const listed = async (
        view: { search?: string; workflowId?: string },
        request: Parameters<WorkflowDao['listRuns']>[2] = newest,
      ): Promise<string[]> => {
        const runs = await dao.listRuns('ann', { search: '', ...view }, request)
        return runs.map(({ id }) => id)
      }
      expect(await listed({})).toEqual(['c', 'b', 'd', 'a'])
      expect(await listed({ workflowId: 'wf-1' })).toEqual(['c', 'a'])
      expect(await listed({ search: 'SCA' })).toEqual(['b'])
      expect(
        await listed(
          {},
          {
            limit: 1,
            descending: true,
            from: { position: { key: T1, id: 'b' }, backwards: false },
          },
        ),
      ).toEqual(['d'])
      await close()
    })

    it('numbers the runs of each Workflow, never giving a kept one’s number again', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow({ id: 'wf-1' }))
      await dao.insert(workflow({ id: 'wf-2' }))
      const numberOf = async (id: string, workflowId: string) =>
        (await dao.insertRun(run({ id, workflowId }))).number
      expect(await numberOf('a', 'wf-1')).toBe(1)
      expect(await numberOf('b', 'wf-1')).toBe(2)
      expect(await numberOf('c', 'wf-2')).toBe(1)
      await dao.deleteRun('a')
      expect(await numberOf('d', 'wf-1')).toBe(3)
      const together = await Promise.all([
        numberOf('e', 'wf-2'),
        numberOf('f', 'wf-2'),
      ])
      expect(together.sort()).toEqual([2, 3])
      await close()
    })

    it('records how a run ended', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      await dao.insertRun(run())
      expect(await dao.endRun('run-1', RunState.Done, T1)).toBe(true)
      expect(await dao.endRun('run-1', RunState.Failed, T2)).toBe(false)
      expect(await dao.findRun('run-1')).toMatchObject({
        state: RunState.Done,
        finishedAt: T1,
      })
      expect(await dao.endRun('missing', RunState.Done, T1)).toBe(false)
      await close()
    })

    it('finds the runs that nothing is doing any more, but not one that just started', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      await dao.insertRun(run({ id: 'left', createdAt: T0 }))
      await dao.insertRun(run({ id: 'ended', createdAt: T0 }))
      await dao.endRun('ended', RunState.Done, T1)
      await dao.insertRun(run({ id: 'new', createdAt: T2 }))
      const found = await dao.listEndedRuns(T1)
      expect(found.map(({ id }) => id)).toEqual(['left'])
      await close()
    })

    it('deletes a run that never started', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      await dao.insertRun(run())
      await dao.deleteRun('run-1')
      expect(await dao.findRun('run-1')).toBeNull()
      await close()
    })

    it('lists the Workflows that use an image, as an input or in the pipeline, while they use it', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow({ id: 'wf-1', definition: withInputs(['a']) }))
      await dao.insert(
        workflow({ id: 'wf-2', definition: drawing('x'), updatedAt: T1 }),
      )
      expect(ids(await dao.listBySource('a'))).toEqual(['wf-1'])
      expect(ids(await dao.listBySource('x'))).toEqual(['wf-2'])

      await dao.applyChange(recorded({ definition: withInputs(['x']) }))
      expect(await dao.listBySource('a')).toEqual([])
      expect(ids(await dao.listBySource('x'))).toEqual(['wf-1', 'wf-2'])

      await dao.moveCursor({
        id: 'wf-1',
        expectedRevision: 1,
        definition: withInputs(['a']),
        cursor: 0,
        now: T2,
      })
      expect(ids(await dao.listBySource('a'))).toEqual(['wf-1'])

      await dao.delete('wf-1')
      expect(await dao.listBySource('a')).toEqual([])
      await close()
    })

    it('keeps an image a Workflow uses from being deleted, and lets it go once nothing does', async () => {
      const { dao, sources, close } = await prepare(create)
      await dao.insert(workflow({ definition: withInputs(['a']) }))
      await dao.insert(workflow({ id: 'wf-2', definition: drawing('x') }))

      await expect(sources.delete('a')).rejects.toBeInstanceOf(ConflictError)
      await expect(sources.delete('x')).rejects.toBeInstanceOf(ConflictError)
      expect(await sources.findById('a')).not.toBeNull()

      await dao.applyChange(recorded({ definition: withInputs([]) }))
      await dao.delete('wf-2')
      await sources.delete('a')
      await sources.delete('x')
      expect(await sources.findById('a')).toBeNull()
      expect(await sources.findById('x')).toBeNull()
      await close()
    })

    it('refuses a Workflow naming an image that does not exist, and leaves it as it was', async () => {
      const { dao, close } = await prepare(create)
      await expect(
        dao.insert(
          workflow({ id: 'wf-new', definition: withInputs(['gone']) }),
        ),
      ).rejects.toThrow(new ValidationError(MISSING_WORKFLOW_IMAGE_MESSAGE))
      expect(await dao.findById('wf-new')).toBeNull()

      const original = workflow()
      await dao.insert(original)
      await expect(
        dao.applyChange(recorded({ definition: drawing('gone') })),
      ).rejects.toBeInstanceOf(ValidationError)
      await expect(
        dao.moveCursor({
          id: 'wf-1',
          expectedRevision: 0,
          definition: withInputs(['gone']),
          cursor: 0,
          now: T2,
        }),
      ).rejects.toBeInstanceOf(ValidationError)
      const kept = await dao.findById('wf-1')
      expect(kept).toMatchObject({ revision: 0, historyCursor: 0 })
      expect(kept?.definition).toEqual(original.definition)
      expect(await dao.findEntry('wf-1', 0)).toBeNull()
      expect(await dao.listBySource('a')).toEqual([])
      await close()
    })

    it('keeps a run after its Workflow is deleted', async () => {
      const { dao, close } = await prepare(create)
      await dao.insert(workflow())
      await dao.insertRun(run())
      await dao.delete('wf-1')
      expect(await dao.findById('wf-1')).toBeNull()
      expect(await dao.findRun('run-1')).toMatchObject({ workflowId: null })
      await close()
    })
  })
}
