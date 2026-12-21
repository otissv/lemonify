import { describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import type { HistoryPatch } from '@/features/pipeline/document-change'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'
import { ConflictError, NotFoundError } from '../../errors.ts'
import type { DocumentDao, DocumentRecord } from '../document-dao.ts'
import type { SourceDao, SourceRecord } from '../source-dao.ts'

export type LibraryFixture = {
  sources: SourceDao
  documents: DocumentDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-01-02T00:00:00.000Z'
const T2 = '2026-01-03T00:00:00.000Z'
const MAX_ENTRIES = 100

/** A valid step id, as Pipelines require UUIDs. */
function stepUuid(name: string): string {
  const digits = [...name]
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
  return `00000000-0000-4000-8000-${digits.padEnd(12, '0').slice(0, 12)}`
}

export function source(overrides: Partial<SourceRecord> = {}): SourceRecord {
  return {
    id: 'src-1',
    ownerId: 'ann',
    contentHash: 'hash-1',
    fileName: 'one.png',
    mediaType: 'image/png',
    bytes: 100,
    width: 10,
    height: 20,
    createdAt: T0,
    ...overrides,
  }
}

export function documentRecord(
  overrides: Partial<DocumentRecord> = {},
): DocumentRecord {
  return {
    id: 'doc-1',
    ownerId: 'ann',
    name: 'One',
    pipeline: pipelineOf(),
    revision: 0,
    historyCursor: 0,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  }
}

function addPatch(stepId: string): HistoryPatch {
  const step = { ...createSharpStep('blur'), id: stepUuid(stepId) }
  return {
    forward: { type: 'add-step', step, index: 0 },
    inverse: { type: 'remove-step', stepId: stepUuid(stepId) },
  }
}

function pipelineWith(stepId: string): Pipeline {
  return pipelineOf({ ...createSharpStep('blur'), id: stepUuid(stepId) })
}

async function setup(create: () => Promise<LibraryFixture>) {
  const fixture = await create()
  await fixture.seedUser('ann')
  await fixture.seedUser('bea')
  await fixture.sources.insert(source())
  await fixture.documents.insert(documentRecord(), ['src-1'])
  return fixture
}

/** Every SourceDao and DocumentDao implementation must pass these. */
export function libraryDaoContract(
  implementation: string,
  create: () => Promise<LibraryFixture>,
): void {
  describe(`SourceDao contract: ${implementation}`, () => {
    it('stores a Source and finds it by id', async () => {
      const { sources, seedUser, close } = await create()
      await seedUser('ann')
      const result = await sources.insert(source())
      expect(result).toEqual({ source: source(), created: true })
      expect(await sources.findById('src-1')).toEqual(source())
      expect(await sources.findById('missing')).toBeNull()
      await close()
    })

    it('returns the same Source when a User uploads the same image again', async () => {
      const { sources, seedUser, close } = await create()
      await seedUser('ann')
      await sources.insert(source())
      const again = await sources.insert(
        source({ id: 'src-2', fileName: 'copy.png' }),
      )
      expect(again.created).toBe(false)
      expect(again.source.id).toBe('src-1')
      expect(await sources.listByOwner('ann')).toHaveLength(1)
      await close()
    })

    it('keeps a separate Source for each User with the same image', async () => {
      const { sources, seedUser, close } = await create()
      await seedUser('ann')
      await seedUser('bea')
      await sources.insert(source())
      const other = await sources.insert(
        source({ id: 'src-2', ownerId: 'bea' }),
      )
      expect(other.created).toBe(true)
      expect(await sources.countByHash('hash-1')).toBe(2)
      await close()
    })

    it('lists only the owner’s Sources, newest first', async () => {
      const { sources, seedUser, close } = await create()
      await seedUser('ann')
      await seedUser('bea')
      await sources.insert(
        source({ id: 'a', contentHash: 'h-a', createdAt: T0 }),
      )
      await sources.insert(
        source({ id: 'b', contentHash: 'h-b', createdAt: T2 }),
      )
      await sources.insert(
        source({ id: 'c', contentHash: 'h-c', ownerId: 'bea' }),
      )
      expect((await sources.listByOwner('ann')).map((s) => s.id)).toEqual([
        'b',
        'a',
      ])
      await close()
    })

    it('deletes an unused Source and counts hashes', async () => {
      const { sources, seedUser, close } = await create()
      await seedUser('ann')
      await sources.insert(source())
      await sources.delete('src-1')
      expect(await sources.findById('src-1')).toBeNull()
      expect(await sources.countByHash('hash-1')).toBe(0)
      await close()
    })

    it('refuses to delete a Source a Document uses, as its image or as an operand, with a ConflictError', async () => {
      const { sources, documents, close } = await setup(create)
      await expect(sources.delete('src-1')).rejects.toThrow(ConflictError)
      expect(await sources.findById('src-1')).not.toBeNull()

      await sources.insert(source({ id: 'src-2', contentHash: 'hash-2' }))
      expect(await documents.listBySource('src-2')).toEqual([])
      await documents.applyChange({
        id: 'doc-1',
        expectedRevision: 0,
        pipeline: pipelineWith('s1'),
        operandSourceIds: ['src-2'],
        patch: addPatch('s1'),
        maxEntries: MAX_ENTRIES,
        now: T1,
      })
      expect((await documents.listBySource('src-2')).map((d) => d.id)).toEqual([
        'doc-1',
      ])
      await expect(sources.delete('src-2')).rejects.toThrow(ConflictError)
      await close()
    })
  })

  describe(`DocumentDao contract: ${implementation}`, () => {
    it('stores a Document and finds it by id', async () => {
      const { documents, close } = await setup(create)
      expect(await documents.findById('doc-1')).toEqual(documentRecord())
      expect(await documents.findById('missing')).toBeNull()
      await close()
    })

    it('lists only the owner’s Documents, newest first', async () => {
      const { documents, seedUser, sources, close } = await setup(create)
      await sources.insert(
        source({ id: 'src-b', ownerId: 'bea', contentHash: 'hb' }),
      )
      await documents.insert(documentRecord({ id: 'doc-2', updatedAt: T2 }), [
        'src-1',
      ])
      await documents.insert(documentRecord({ id: 'doc-3', ownerId: 'bea' }), [
        'src-b',
      ])
      await seedUser('ann')
      expect((await documents.listByOwner('ann')).map((d) => d.id)).toEqual([
        'doc-2',
        'doc-1',
      ])
      await close()
    })

    describe('order', () => {
      async function three(create: Parameters<typeof setup>[0]) {
        const fixture = await setup(create)
        for (const id of ['doc-2', 'doc-3']) {
          await fixture.documents.insert(documentRecord({ id }), ['src-1'])
        }
        return fixture
      }

      async function ids(
        documents: {
          listByOwner: (owner: string) => Promise<Array<{ id: string }>>
        },
        owner = 'ann',
      ): Promise<string[]> {
        return (await documents.listByOwner(owner)).map((d) => d.id)
      }

      it('puts a new Document first', async () => {
        const { documents, close } = await three(create)
        expect(await ids(documents)).toEqual(['doc-3', 'doc-2', 'doc-1'])
        await close()
      })

      it('keeps the order when a Document is renamed or changed', async () => {
        const { documents, close } = await three(create)
        await documents.rename('doc-1', 'Renamed', T2)
        await documents.applyChange({
          id: 'doc-2',
          expectedRevision: 0,
          pipeline: pipelineWith('s1'),
          operandSourceIds: ['src-1'],
          patch: addPatch('s1'),
          maxEntries: MAX_ENTRIES,
          now: T2,
        })
        expect(await ids(documents)).toEqual(['doc-3', 'doc-2', 'doc-1'])
        await close()
      })

      it('moves a Document to a place in the list', async () => {
        const { documents, close } = await three(create)
        await documents.move('ann', 'doc-1', 0)
        expect(await ids(documents)).toEqual(['doc-1', 'doc-3', 'doc-2'])
        await documents.move('ann', 'doc-1', 2)
        expect(await ids(documents)).toEqual(['doc-3', 'doc-2', 'doc-1'])
        await documents.move('ann', 'doc-3', 1)
        expect(await ids(documents)).toEqual(['doc-2', 'doc-3', 'doc-1'])
        await close()
      })

      it('puts a Document at the ends when the place is beyond them', async () => {
        const { documents, close } = await three(create)
        await documents.move('ann', 'doc-2', 99)
        expect(await ids(documents)).toEqual(['doc-3', 'doc-1', 'doc-2'])
        await documents.move('ann', 'doc-2', -5)
        expect(await ids(documents)).toEqual(['doc-2', 'doc-3', 'doc-1'])
        await close()
      })

      it('keeps the order after a Document is deleted and a new one added', async () => {
        const { documents, close } = await three(create)
        await documents.move('ann', 'doc-1', 0)
        await documents.delete('doc-3')
        await documents.insert(documentRecord({ id: 'doc-4' }), ['src-1'])
        expect(await ids(documents)).toEqual(['doc-4', 'doc-1', 'doc-2'])
        await close()
      })

      it('leaves other Users’ order alone, and refuses a Document that is not the User’s', async () => {
        const { documents, sources, seedUser, close } = await three(create)
        await seedUser('bea')
        await sources.insert(
          source({ id: 'src-b', ownerId: 'bea', contentHash: 'hb' }),
        )
        await documents.insert(
          documentRecord({ id: 'doc-b1', ownerId: 'bea' }),
          ['src-b'],
        )
        await documents.insert(
          documentRecord({ id: 'doc-b2', ownerId: 'bea' }),
          ['src-b'],
        )
        await documents.move('ann', 'doc-1', 0)
        expect(await ids(documents, 'bea')).toEqual(['doc-b2', 'doc-b1'])
        await expect(documents.move('ann', 'doc-b1', 0)).rejects.toThrow(
          NotFoundError,
        )
        await expect(documents.move('ann', 'nope', 0)).rejects.toThrow(
          NotFoundError,
        )
        await close()
      })
    })

    it('renames a Document and refuses a missing one', async () => {
      const { documents, close } = await setup(create)
      const renamed = await documents.rename('doc-1', 'Renamed', T1)
      expect(renamed).toMatchObject({
        name: 'Renamed',
        updatedAt: T1,
        revision: 0,
      })
      await expect(documents.rename('missing', 'x', T1)).rejects.toThrow(
        NotFoundError,
      )
      await close()
    })

    it('records a change: new Pipeline, entry at the cursor, revision up by one', async () => {
      const { documents, close } = await setup(create)
      const changed = await documents.applyChange({
        id: 'doc-1',
        expectedRevision: 0,
        pipeline: pipelineWith('s1'),
        operandSourceIds: [],
        patch: addPatch('s1'),
        maxEntries: MAX_ENTRIES,
        now: T1,
      })
      expect(changed).toMatchObject({
        revision: 1,
        historyCursor: 1,
        updatedAt: T1,
      })
      expect(changed.pipeline).toEqual(pipelineWith('s1'))
      const entry = await documents.findEntry('doc-1', 0)
      expect(entry?.patch).toEqual(addPatch('s1'))
      expect(await documents.findEntry('doc-1', 1)).toBeNull()
      await close()
    })

    it('refuses a change made on an old revision, changing nothing', async () => {
      const { documents, close } = await setup(create)
      const change = {
        id: 'doc-1',
        pipeline: pipelineWith('s1'),
        operandSourceIds: [],
        patch: addPatch('s1'),
        maxEntries: MAX_ENTRIES,
        now: T1,
      }
      await documents.applyChange({ ...change, expectedRevision: 0 })
      await expect(
        documents.applyChange({ ...change, expectedRevision: 0 }),
      ).rejects.toThrow(ConflictError)
      expect((await documents.findById('doc-1'))?.revision).toBe(1)
      await expect(
        documents.applyChange({
          ...change,
          id: 'missing',
          expectedRevision: 0,
        }),
      ).rejects.toThrow(NotFoundError)
      await close()
    })

    it('drops the undone entries when a new change is made after an undo', async () => {
      const { documents, close } = await setup(create)
      const base = {
        id: 'doc-1',
        operandSourceIds: [],
        maxEntries: MAX_ENTRIES,
      }
      await documents.applyChange({
        ...base,
        expectedRevision: 0,
        pipeline: pipelineWith('s1'),
        patch: addPatch('s1'),
        now: T1,
      })
      await documents.applyChange({
        ...base,
        expectedRevision: 1,
        pipeline: pipelineWith('s2'),
        patch: addPatch('s2'),
        now: T1,
      })
      await documents.moveCursor({
        id: 'doc-1',
        expectedRevision: 2,
        pipeline: pipelineWith('s1'),
        operandSourceIds: [],
        cursor: 1,
        now: T2,
      })
      const after = await documents.applyChange({
        ...base,
        expectedRevision: 3,
        pipeline: pipelineWith('s3'),
        patch: addPatch('s3'),
        now: T2,
      })
      expect(after.historyCursor).toBe(2)
      expect((await documents.findEntry('doc-1', 1))?.patch).toEqual(
        addPatch('s3'),
      )
      expect(await documents.findEntry('doc-1', 2)).toBeNull()
      await close()
    })

    it('moves the cursor and the Pipeline for undo and redo, raising the revision', async () => {
      const { documents, close } = await setup(create)
      await documents.applyChange({
        id: 'doc-1',
        expectedRevision: 0,
        pipeline: pipelineWith('s1'),
        operandSourceIds: [],
        patch: addPatch('s1'),
        maxEntries: MAX_ENTRIES,
        now: T1,
      })
      const undone = await documents.moveCursor({
        id: 'doc-1',
        expectedRevision: 1,
        pipeline: pipelineOf(),
        operandSourceIds: [],
        cursor: 0,
        now: T2,
      })
      expect(undone).toMatchObject({ revision: 2, historyCursor: 0 })
      expect(undone.pipeline).toEqual(pipelineOf())
      expect(await documents.findEntry('doc-1', 0)).not.toBeNull()
      await expect(
        documents.moveCursor({
          id: 'doc-1',
          expectedRevision: 1,
          pipeline: pipelineOf(),
          operandSourceIds: [],
          cursor: 0,
          now: T2,
        }),
      ).rejects.toThrow(ConflictError)
      await close()
    })

    it('lists the entries in a range of positions, in order, leaving out positions it does not hold', async () => {
      const { documents, close } = await setup(create)
      for (let i = 0; i < 3; i += 1) {
        await documents.applyChange({
          id: 'doc-1',
          expectedRevision: i,
          pipeline: pipelineWith(`s${i}`),
          operandSourceIds: [],
          patch: addPatch(`s${i}`),
          maxEntries: MAX_ENTRIES,
          now: T1,
        })
      }
      const listed = await documents.listEntries('doc-1', -2, 2)
      expect(listed.map(({ position }) => position)).toEqual([0, 1])
      expect(listed[1]?.patch).toEqual(addPatch('s1'))
      expect(
        (await documents.listEntries('doc-1', 1, 9)).map(
          ({ position }) => position,
        ),
      ).toEqual([1, 2])
      expect(await documents.listEntries('doc-2', 0, 9)).toEqual([])
      await close()
    })

    it('keeps at most the newest entries and drops the oldest', async () => {
      const { documents, close } = await setup(create)
      const total = 5
      const keep = 3
      for (let i = 0; i < total; i += 1) {
        await documents.applyChange({
          id: 'doc-1',
          expectedRevision: i,
          pipeline: pipelineWith(`s${i}`),
          operandSourceIds: [],
          patch: addPatch(`s${i}`),
          maxEntries: keep,
          now: T1,
        })
      }
      expect(await documents.findEntry('doc-1', 0)).toBeNull()
      expect(await documents.findEntry('doc-1', 1)).toBeNull()
      expect(await documents.findEntry('doc-1', 2)).not.toBeNull()
      expect(await documents.findEntry('doc-1', 4)).not.toBeNull()
      expect((await documents.findById('doc-1'))?.historyCursor).toBe(total)
      await close()
    })

    it('lists the Documents that use a Source as their image or an operand', async () => {
      const { documents, sources, close } = await setup(create)
      await sources.insert(source({ id: 'src-2', contentHash: 'hash-2' }))
      await documents.insert(documentRecord({ id: 'doc-2', updatedAt: T1 }), [
        'src-2',
      ])
      await documents.applyChange({
        id: 'doc-1',
        expectedRevision: 0,
        pipeline: pipelineWith('s1'),
        operandSourceIds: ['src-1', 'src-2'],
        patch: addPatch('s1'),
        maxEntries: MAX_ENTRIES,
        now: T2,
      })
      expect((await documents.listBySource('src-2')).map((d) => d.id)).toEqual([
        'doc-1',
        'doc-2',
      ])
      expect((await documents.listBySource('src-1')).map((d) => d.id)).toEqual([
        'doc-1',
      ])
      await close()
    })

    it('unlinks operands that a change no longer uses', async () => {
      const { documents, sources, close } = await setup(create)
      await sources.insert(source({ id: 'src-2', contentHash: 'hash-2' }))
      const base = { id: 'doc-1', maxEntries: MAX_ENTRIES, now: T1 }
      await documents.applyChange({
        ...base,
        expectedRevision: 0,
        pipeline: pipelineWith('s1'),
        operandSourceIds: ['src-2'],
        patch: addPatch('s1'),
      })
      await documents.applyChange({
        ...base,
        expectedRevision: 1,
        pipeline: pipelineWith('s2'),
        operandSourceIds: [],
        patch: addPatch('s2'),
      })
      expect(await documents.listBySource('src-2')).toEqual([])
      await sources.delete('src-2')
      expect(await sources.findById('src-2')).toBeNull()
      await close()
    })

    it('deletes a Document with its History and operand links, never its Source', async () => {
      const { documents, sources, close } = await setup(create)
      await sources.insert(source({ id: 'src-2', contentHash: 'hash-2' }))
      await documents.applyChange({
        id: 'doc-1',
        expectedRevision: 0,
        pipeline: pipelineWith('s1'),
        operandSourceIds: ['src-2'],
        patch: addPatch('s1'),
        maxEntries: MAX_ENTRIES,
        now: T1,
      })
      await documents.delete('doc-1')
      expect(await documents.findById('doc-1')).toBeNull()
      expect(await documents.findEntry('doc-1', 0)).toBeNull()
      expect(await documents.listBySource('src-2')).toEqual([])
      expect(await sources.findById('src-1')).not.toBeNull()
      await close()
    })
  })
}
