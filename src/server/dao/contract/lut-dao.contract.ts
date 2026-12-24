import { beforeEach, afterEach, describe, expect, it } from 'vitest'

import { createLutStep } from '@/features/luts/lut-step'
import { createGroupStep } from '@/features/pipeline/pipeline'
import { createWorkflow } from '@/features/workflows/workflow'
import { pipelineOf } from '@/test/pipelines'

import { ConflictError } from '../../errors.ts'
import type { DocumentDao } from '../document-dao.ts'
import type {
  LutDao,
  LutListItem,
  LutRecord,
  LutsAsked,
  StandardLutRecord,
  UserLutRecord,
} from '../lut-dao.ts'
import type { WorkflowDao } from '../workflow-dao.ts'
import { documentRecord } from './library-dao.contract.ts'
import { workflow } from './workflow-dao.contract.ts'

export type LutFixture = {
  luts: LutDao
  documents: DocumentDao
  workflows: WorkflowDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const EVERY = 10_000
const ID = '00000000-0000-4000-8000-000000000001'

function lut(overrides: Partial<UserLutRecord> = {}): UserLutRecord {
  return {
    id: ID,
    ownerId: 'ann',
    category: null,
    subcategory: null,
    description: null,
    contentHash: 'a'.repeat(64),
    name: 'Warm',
    dimension: 3,
    size: 33,
    bytes: 431_280,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function definitionWith(lutId: string) {
  const { pipeline, inputs, output, canvasSize } = createWorkflow('With LUT')
  return {
    pipeline: {
      ...pipeline,
      steps: [...pipeline.steps, createLutStep(lutId)],
    },
    inputs,
    output,
    canvasSize,
  }
}

function standard(record: LutRecord): StandardLutRecord {
  const { ownerId, category, subcategory, description } = record
  if (
    ownerId !== null ||
    category === null ||
    subcategory === null ||
    description === null
  ) {
    throw new Error(`${record.id} is not a standard LUT.`)
  }
  return { ...record, ownerId, category, subcategory, description }
}

/** Every LutDao, with the DocumentDao and WorkflowDao that link its LUTs, must pass these. */
export function lutDaoContract(
  implementation: string,
  create: () => Promise<LutFixture>,
): void {
  describe(`LutDao (${implementation})`, () => {
    let fixture: LutFixture

    async function standardLuts(
      shelf: Pick<LutsAsked, 'category' | 'subcategory'> = {},
    ): Promise<LutRecord[]> {
      const items = await fixture.luts.listPage(
        { ownerId: null, words: [], ...shelf },
        'name',
        { limit: EVERY, descending: false },
      )
      return items.map((item) => item.lut)
    }

    beforeEach(async () => {
      fixture = await create()
      await fixture.seedUser('ann')
      await fixture.seedUser('bea')
      await fixture.luts.insert(lut())
    })

    afterEach(async () => {
      await fixture.close()
    })

    it('keeps one of a LUT added twice under a name by a person, and one each for two people', async () => {
      const again = await fixture.luts.insert(
        lut({ id: ID.replace(/1$/, '2') }),
      )
      const theirs = await fixture.luts.insert(
        lut({ id: ID.replace(/1$/, '3'), ownerId: 'bea' }),
      )

      expect(again).toEqual({ lut: lut(), created: false })
      expect(theirs.created).toBe(true)
      expect(await fixture.luts.countByHash(lut().contentHash)).toBe(2)
      expect(await fixture.luts.count({ ownerId: 'ann', words: [] })).toBe(1)
    })

    it('keeps two LUTs with the same colours apart: deleting one leaves the other', async () => {
      const copy = lut({ id: ID.replace(/1$/, '2'), name: 'Copy' })
      expect(await fixture.luts.insert(copy)).toEqual({
        lut: copy,
        created: true,
      })

      await fixture.luts.delete(ID)

      expect(await fixture.luts.findById(copy.id)).toEqual(copy)
      expect(await fixture.luts.countByHash(copy.contentHash)).toBe(1)
    })

    it('keeps one of a LUT added many times at once', async () => {
      const added = await Promise.all(
        ['5', '6', '7'].map((last) =>
          fixture.luts.insert(
            lut({ id: ID.replace(/1$/, last), name: 'Same moment' }),
          ),
        ),
      )
      expect(added.filter(({ created }) => created)).toHaveLength(1)
      expect(new Set(added.map((each) => each.lut.id)).size).toBe(1)
    })

    it('lists a person’s own by when they were added or by name, 2 before 10, a page at a time', async () => {
      const own: ReadonlyArray<[string, string, string]> = [
        ['4', 'Film 10', '2026-02-01T00:00:00.000Z'],
        ['5', 'film 2', '2026-03-01T00:00:00.000Z'],
      ]
      for (const [last, name, createdAt] of own) {
        const id = ID.replace(/1$/, last)
        const contentHash = last.repeat(64)
        await fixture.luts.insert(lut({ id, name, createdAt, contentHash }))
      }
      const theirs = { id: ID.replace(/1$/, '6'), ownerId: 'bea' }
      await fixture.luts.insert(lut(theirs))
      const asked = { ownerId: 'ann', words: [] }
      const namesOf = (items: ReadonlyArray<LutListItem>): string[] =>
        items.map((item) => item.lut.name)

      const byName = { limit: 2, descending: false }
      const first = await fixture.luts.listPage(asked, 'name', byName)
      expect(namesOf(first)).toEqual(['film 2', 'Film 10'])
      const last = first.at(-1)
      if (last === undefined) throw new Error('No LUTs.')
      const from = {
        position: { key: last.key, id: last.lut.id },
        backwards: false,
      }
      expect(
        namesOf(
          await fixture.luts.listPage(asked, 'name', { ...byName, from }),
        ),
      ).toEqual(['Warm'])

      const newest = { limit: 9, descending: true }
      expect(
        namesOf(await fixture.luts.listPage(asked, 'createdAt', newest)),
      ).toEqual(['film 2', 'Film 10', 'Warm'])
      expect(await fixture.luts.count(asked)).toBe(3)
    })

    it('finds those whose name holds every word', async () => {
      const film = ID.replace(/1$/, '4')
      const contentHash = 'b'.repeat(64)
      await fixture.luts.insert(
        lut({ id: film, name: 'Warm Film', contentHash }),
      )
      const found = (...words: string[]): Promise<string[]> =>
        fixture.luts.matching({ ownerId: 'ann', words }, 'name', false)

      expect(await found('film', 'WARM')).toEqual([film])
      expect(await found('warm')).toEqual([ID, film])
      expect(await found('cold')).toEqual([])
      expect(await found('%')).toEqual([])
      expect(
        await fixture.luts.count({ ownerId: 'ann', words: ['film'] }),
      ).toBe(1)
    })

    it('lists the standard LUTs apart from every person’s own, narrowed to a category or subcategory', async () => {
      const all = await standardLuts()
      expect(all.length).toBeGreaterThan(0)
      expect(all.every(({ ownerId }) => ownerId === null)).toBe(true)

      const moods = await standardLuts({ category: 'color-moods' })
      expect(moods).toEqual(
        all.filter(({ category }) => category === 'color-moods'),
      )
      const shelf = { category: 'cinematic', subcategory: 'warm' }
      const warm = await standardLuts(shelf)
      expect(warm.length).toBeGreaterThan(3)
      expect(warm).toEqual(
        all.filter(
          ({ category, subcategory }) =>
            category === shelf.category && subcategory === shelf.subcategory,
        ),
      )
      expect(
        await fixture.luts.count({ ownerId: null, words: [], ...shelf }),
      ).toBe(warm.length)
    })

    it('finds by id those a person can use: their own and standard ones', async () => {
      const [shipped] = await standardLuts()
      if (shipped === undefined) throw new Error('No standard LUT.')
      const theirs = ID.replace(/1$/, '3')
      await fixture.luts.insert(lut({ id: theirs, ownerId: 'bea' }))

      const found = await fixture.luts.findUsable('ann', [
        ID,
        theirs,
        shipped.id,
        'none',
      ])
      expect(found).toHaveLength(2)
      expect(found).toEqual(expect.arrayContaining([lut(), shipped]))
    })

    it('forgets only a person’s own LUTs that nothing uses', async () => {
      const [shipped] = await standardLuts()
      if (shipped === undefined) throw new Error('No standard LUT.')
      const free = ID.replace(/1$/, '4')
      const theirs = ID.replace(/1$/, '3')
      await fixture.luts.insert(lut({ id: free, contentHash: 'b'.repeat(64) }))
      await fixture.luts.insert(lut({ id: theirs, ownerId: 'bea' }))
      const pipeline = pipelineOf(createLutStep(ID))
      await fixture.documents.insert(documentRecord({ pipeline }), [])

      const asked = [ID, free, theirs, shipped.id, 'none']
      expect(await fixture.luts.deleteUnused('ann', asked)).toEqual([free])
      for (const id of [ID, theirs, shipped.id]) {
        expect(await fixture.luts.findById(id)).not.toBeNull()
      }
    })

    it('brings the standard LUTs up to the catalogue: added, changed and removed', async () => {
      const [first, second, ...rest] = await standardLuts()
      if (first === undefined || second === undefined) {
        throw new Error('No standard LUTs.')
      }
      const renamed = {
        ...first,
        name: 'Aardvark',
        description: 'Changed.',
        subcategory: 'cool',
      }
      const added = {
        ...second,
        id: 'standard-new',
        name: 'Aaron',
        contentHash: 'f'.repeat(64),
      }

      await fixture.luts.syncStandard([renamed, added, ...rest].map(standard))

      expect(await fixture.luts.findById(first.id)).toEqual(renamed)
      expect(await fixture.luts.findById(added.id)).toEqual(added)
      expect(await fixture.luts.findById(second.id)).toBeNull()
      expect(await standardLuts()).toHaveLength(rest.length + 2)
      expect(await fixture.luts.findById(ID)).toEqual(lut())
    })

    it('keeps a standard LUT a document uses when the catalogue drops it', async () => {
      const [first, ...rest] = await standardLuts()
      if (first === undefined) throw new Error('No standard LUT.')
      const pipeline = pipelineOf(createLutStep(first.id))
      await fixture.documents.insert(documentRecord({ pipeline }), [])

      await fixture.luts.syncStandard(rest.map(standard))

      expect(await fixture.luts.findById(first.id)).toEqual(first)
    })

    it('forgets a LUT nothing uses', async () => {
      await fixture.luts.delete(ID)
      expect(await fixture.luts.findById(ID)).toBeNull()
    })

    it('refuses to forget a LUT a document uses, even inside a group, and says which documents do', async () => {
      const pipeline = pipelineOf(createGroupStep([createLutStep(ID)]))
      await fixture.documents.insert(documentRecord({ pipeline }), [])

      expect(await fixture.documents.listByLut(ID)).toMatchObject([
        { id: 'doc-1' },
      ])
      await expect(fixture.luts.delete(ID)).rejects.toThrow(ConflictError)
    })

    it('refuses to forget a LUT a workflow uses, and says which workflows do', async () => {
      await fixture.workflows.insert(
        workflow({ definition: definitionWith(ID) }),
      )

      expect(await fixture.workflows.listByLut(ID)).toMatchObject([
        { id: 'wf-1' },
      ])
      await expect(fixture.luts.delete(ID)).rejects.toThrow(ConflictError)
    })
  })
}
