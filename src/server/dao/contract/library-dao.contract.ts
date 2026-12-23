import { describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import type { HistoryPatch } from '@/features/pipeline/document-change'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'
import { ConflictError, NotFoundError } from '../../errors.ts'
import type { DocumentPlace } from '@/features/documents/document'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type {
  DetailsChange,
  DocumentDao,
  DocumentRecord,
} from '../document-dao.ts'
import type { ImageSort } from '@/features/sources/image-requests'
import type { PageRequest } from '../../lists/page.ts'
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
/** More than halving the room between two places can go on for. */
const ROOMLESS_MOVES = 70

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
    detailsRevision: 0,
    historyCursor: 0,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  }
}

function details(overrides: Partial<DetailsChange>): DetailsChange {
  return {
    id: 'doc-1',
    ownerId: 'ann',
    expectedRevision: 0,
    now: T2,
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
      expect(await sources.countByOwner('ann')).toBe(1)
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

    it('gives a page of the owner’s Sources in each order', async () => {
      const { sources, seedUser, close } = await create()
      await seedUser('ann')
      await seedUser('bea')
      const added: Array<Partial<SourceRecord>> = [
        { id: 'a', fileName: 'img10.png', bytes: 30, createdAt: T0 },
        { id: 'b', fileName: 'IMG2.png', bytes: 5_000_000_000, createdAt: T2 },
        { id: 'c', fileName: 'art.png', bytes: 200, createdAt: T1 },
        { id: 'd', fileName: 'img10.png', bytes: 30, createdAt: T1 },
        { id: 'e', fileName: 'aaa.png', ownerId: 'bea' },
      ]
      for (const each of added) {
        await sources.insert(source({ contentHash: `h-${each.id}`, ...each }))
      }
      const orders: Array<[ImageSort, boolean, string]> = [
        ['newest', true, 'bdca'],
        ['oldest', false, 'acdb'],
        ['name', false, 'cbad'],
        ['largest', true, 'bcda'],
      ]
      for (const [sort, descending, expected] of orders) {
        const first = await sources.listPage('ann', sort, {
          limit: 3,
          descending,
        })
        const ids = first.map(({ source: { id } }) => id)
        expect(ids.join('')).toBe(expected.slice(0, 3))
        const last = first.at(1)
        if (last === undefined) throw new Error('The page is too short.')
        const position = { key: last.key, id: last.source.id }
        const after = await sources.listPage('ann', sort, {
          limit: 3,
          descending,
          from: { position, backwards: false },
        })
        expect(after.map(({ source: { id } }) => id).join('')).toBe(
          expected.slice(2),
        )
        const before = await sources.listPage('ann', sort, {
          limit: 3,
          descending,
          from: { position, backwards: true },
        })
        expect(before.map(({ source: { id } }) => id).join('')).toBe(
          expected.slice(0, 1),
        )
      }
      await close()
    })

    it('counts and finds the owner’s Sources by id', async () => {
      const { sources, seedUser, close } = await create()
      await seedUser('ann')
      await seedUser('bea')
      await sources.insert(source({ id: 'a', contentHash: 'h-a' }))
      await sources.insert(source({ id: 'b', contentHash: 'h-b' }))
      await sources.insert(
        source({ id: 'c', contentHash: 'h-c', ownerId: 'bea' }),
      )
      expect(await sources.countByOwner('ann')).toBe(2)
      const found = await sources.findMany('ann', ['b', 'c', 'gone'])
      expect(found).toEqual([source({ id: 'b', contentHash: 'h-b' })])
      expect(await sources.findMany('ann', [])).toEqual([])
      expect(await sources.heldHashes('ann', ['h-b', 'h-c', 'none'])).toEqual(
        new Set(['h-b']),
      )
      expect(await sources.heldHashes('ann', [])).toEqual(new Set())
      await close()
    })

    it('deletes only the owner’s Sources that nothing uses', async () => {
      const { sources, documents, seedUser, close } = await create()
      await seedUser('ann')
      await seedUser('bea')
      for (const id of ['used', 'free', 'spare']) {
        await sources.insert(source({ id, contentHash: `h-${id}` }))
      }
      await sources.insert(
        source({ id: 'bea-1', contentHash: 'h-bea', ownerId: 'bea' }),
      )
      await documents.insert(
        documentRecord({
          pipeline: pipelineOf(createPixelLayerStep('used')),
        }),
        ['used'],
      )
      const deleted = await sources.deleteUnused('ann', [
        'used',
        'free',
        'bea-1',
        'gone',
      ])
      expect(deleted).toEqual(['free'])
      expect(await sources.countByOwner('ann')).toBe(2)
      expect(await sources.countByOwner('bea')).toBe(1)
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
        await documents.updateDetails(details({ name: 'Renamed' }))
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

      it('puts a Document before or after another', async () => {
        const { documents, close } = await three(create)
        const moves: Array<[string, DocumentPlace, string[]]> = [
          ['doc-1', { before: 'doc-3' }, ['doc-1', 'doc-3', 'doc-2']],
          ['doc-1', { after: 'doc-2' }, ['doc-3', 'doc-2', 'doc-1']],
          ['doc-3', { after: 'doc-2' }, ['doc-2', 'doc-3', 'doc-1']],
          ['doc-1', { before: 'doc-3' }, ['doc-2', 'doc-1', 'doc-3']],
          ['doc-1', { before: 'doc-1' }, ['doc-2', 'doc-1', 'doc-3']],
        ]
        const revisions = new Map<string, number>()
        for (const [id, place, order] of moves) {
          const expectedRevision = revisions.get(id) ?? 0
          const moved = await documents.updateDetails(
            details({ id, place, expectedRevision }),
          )
          revisions.set(id, moved.detailsRevision)
          expect(await ids(documents)).toEqual(order)
        }
        await close()
      })

      it('goes on finding room between two Documents however often one is put there', async () => {
        const { documents, close } = await three(create)
        for (let count = 0; count < ROOMLESS_MOVES; count += 1) {
          const [first, second, last] = await ids(documents)
          if (!first || !second || !last) throw new Error('three are listed')
          await documents.updateDetails(
            details({
              id: last,
              place: { before: second },
              expectedRevision: (await documents.findById(last))
                ?.detailsRevision,
            }),
          )
          expect(await ids(documents)).toEqual([first, last, second])
        }
        await close()
      })

      it('keeps the order after a Document is deleted and a new one added', async () => {
        const { documents, close } = await three(create)
        await documents.updateDetails(details({ place: { before: 'doc-3' } }))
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
        await documents.updateDetails(details({ place: { before: 'doc-3' } }))
        expect(await ids(documents, 'bea')).toEqual(['doc-b2', 'doc-b1'])
        for (const wrong of [
          { id: 'doc-b1', place: { before: 'doc-1' } },
          { id: 'nope', place: { before: 'doc-1' } },
          { place: { after: 'doc-b1' }, expectedRevision: 1 },
          { place: { before: 'nope' }, expectedRevision: 1 },
        ]) {
          await expect(documents.updateDetails(details(wrong))).rejects.toThrow(
            NotFoundError,
          )
        }
        expect(await ids(documents)).toEqual(['doc-1', 'doc-3', 'doc-2'])
        await close()
      })
    })

    it('renames a Document, leaving its edits at their revision', async () => {
      const { documents, close } = await setup(create)
      const renamed = await documents.updateDetails(
        details({ name: 'Renamed' }),
      )
      expect(renamed).toEqual({
        id: 'doc-1',
        name: 'Renamed',
        source: null,
        revision: 0,
        detailsRevision: 1,
        updatedAt: T2,
      })
      expect(await documents.findById('doc-1')).toMatchObject({
        name: 'Renamed',
        revision: 0,
        detailsRevision: 1,
        updatedAt: T2,
      })
      await close()
    })

    it('does not call a Document changed when it only moved', async () => {
      const { documents, close } = await setup(create)
      await documents.insert(documentRecord({ id: 'doc-2' }), [])
      expect(
        await documents.updateDetails(details({ place: { before: 'doc-2' } })),
      ).toMatchObject({ detailsRevision: 1, updatedAt: T0 })
      await close()
    })

    it('refuses a new name or place made on details that have changed since', async () => {
      const { documents, close } = await setup(create)
      const changes = await Promise.allSettled(
        ['A', 'B'].map((name) => documents.updateDetails(details({ name }))),
      )
      expect(changes.map(({ status }) => status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ])
      await expect(
        documents.updateDetails(details({ name: 'C' })),
      ).rejects.toMatchObject({ code: 'out_of_date' })
      expect((await documents.findById('doc-1'))?.detailsRevision).toBe(1)
      await close()
    })

    describe('list', () => {
      const FIRST_PAGE = { limit: 10, descending: false }

      /** Four of Ann's documents, one of them without an image, and one of Bea's. */
      async function listed() {
        const fixture = await setup(create)
        const { documents, sources } = fixture
        await sources.insert(
          source({ id: 'src-2', contentHash: 'h2', fileName: 'Lemon_50%.png' }),
        )
        await documents.insert(
          documentRecord({
            id: 'doc-2',
            name: 'apple',
            pipeline: pipelineOf(createPixelLayerStep('src-2')),
            createdAt: T1,
            updatedAt: T1,
          }),
          ['src-2'],
        )
        await documents.insert(
          documentRecord({
            id: 'doc-3',
            name: 'Émile',
            createdAt: T2,
            updatedAt: T2,
          }),
          [],
        )
        await documents.insert(
          documentRecord({ id: 'doc-4', name: 'Banana', updatedAt: T2 }),
          [],
        )
        await documents.insert(
          documentRecord({ id: 'doc-b', ownerId: 'bea', name: 'apple' }),
          [],
        )
        return fixture
      }

      it.each([
        ['order', false, ['doc-4', 'doc-3', 'doc-2', 'doc-1']],
        ['changed', true, ['doc-4', 'doc-3', 'doc-2', 'doc-1']],
        ['newest', true, ['doc-3', 'doc-2', 'doc-4', 'doc-1']],
        ['name', false, ['doc-2', 'doc-4', 'doc-3', 'doc-1']],
      ] as const)(
        'gives the owner’s Documents by %s, a page at a time',
        async (sort, descending, expected) => {
          const { documents, close } = await listed()
          const view = { search: '', sort }
          const seen: string[] = []
          let from: PageRequest['from']
          for (;;) {
            const items = await documents.listPage('ann', view, {
              limit: 3,
              descending,
              ...(from === undefined ? {} : { from }),
            })
            const last = items.at(-1)
            if (last === undefined) break
            seen.push(...items.map(({ summary }) => summary.id))
            from = {
              position: { key: last.key, id: last.summary.id },
              backwards: false,
            }
          }
          expect(seen).toEqual(expected)
          await close()
        },
      )

      it('says what a row shows, with the image the Document shows', async () => {
        const { documents, close } = await listed()
        const [found] = await documents.listPage(
          'ann',
          { search: 'apple', sort: 'order' },
          FIRST_PAGE,
        )
        const { ownerId, contentHash, createdAt, ...image } = source({
          id: 'src-2',
          fileName: 'Lemon_50%.png',
        })
        expect(found?.summary).toEqual({
          id: 'doc-2',
          name: 'apple',
          source: image,
          revision: 0,
          detailsRevision: 0,
          updatedAt: T1,
        })
        await close()
      })

      it('shows the image an edit or an undo leaves the Document with', async () => {
        const { documents, close } = await listed()
        const image = async () =>
          (
            await documents.listPage(
              'ann',
              { search: 'One', sort: 'order' },
              FIRST_PAGE,
            )
          )[0]?.summary.source?.id
        const change = {
          id: 'doc-1',
          expectedRevision: 0,
          pipeline: pipelineOf(createPixelLayerStep('src-2')),
          operandSourceIds: ['src-2'],
          patch: addPatch('s1'),
          maxEntries: MAX_ENTRIES,
          now: T1,
        }
        await documents.applyChange(change)
        expect(await image()).toBe('src-2')
        await documents.moveCursor({
          id: 'doc-1',
          expectedRevision: 1,
          pipeline: pipelineOf(),
          operandSourceIds: [],
          cursor: 0,
          now: T2,
        })
        expect(await image()).toBeUndefined()
        await close()
      })

      it.each([
        ['APP', ['doc-2']],
        ['lemon', ['doc-2']],
        ['50%', ['doc-2']],
        ['n_5', ['doc-2']],
        ['a_a', []],
        ['%', ['doc-2']],
        ['\\', []],
        ['an', ['doc-4']],
      ])('finds %j in names and file names', async (search, expected) => {
        const { documents, close } = await listed()
        const found = await documents.listPage(
          'ann',
          { search, sort: 'order' },
          FIRST_PAGE,
        )
        expect(found.map(({ summary }) => summary.id)).toEqual(expected)
        await close()
      })

      it('gives every name', async () => {
        const { documents, close } = await listed()
        expect((await documents.listNames('ann')).sort()).toEqual([
          'Banana',
          'One',
          'apple',
          'Émile',
        ])
        await close()
      })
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
