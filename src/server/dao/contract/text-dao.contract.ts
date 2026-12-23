import { describe, expect, it } from 'vitest'

import type { SourceDao } from '../source-dao.ts'
import { MatchedBy } from '@/features/sources/search-match'
import type { TextDao } from '../text-dao.ts'
import { source } from './library-dao.contract.ts'

export type TextFixture = {
  texts: TextDao
  sources: SourceDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const LATIN = 'latin'
const GREEK = 'greek'
const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-01-02T00:00:00.000Z'

async function setup(create: () => Promise<TextFixture>): Promise<TextFixture> {
  const fixture = await create()
  await fixture.seedUser('ann')
  await fixture.seedUser('bea')
  for (const [index, id] of ['src-1', 'src-2', 'src-3'].entries())
    await fixture.sources.insert(
      source({
        id,
        contentHash: `hash-${id}`,
        createdAt: `2026-01-0${index + 1}T00:00:00.000Z`,
      }),
    )
  await fixture.sources.insert(
    source({ id: 'bea-1', ownerId: 'bea', contentHash: 'hash-bea' }),
  )
  return fixture
}

async function using(
  create: () => Promise<TextFixture>,
  test: (fixture: TextFixture) => Promise<void>,
): Promise<void> {
  const fixture = await setup(create)
  try {
    await test(fixture)
  } finally {
    await fixture.close()
  }
}

/** What every TextDao must do, run against the memory and Postgres ones. */
export function textDaoContract(
  name: string,
  create: () => Promise<TextFixture>,
): void {
  describe(`${name} TextDao`, () => {
    it('keeps the text read in a picture and gives it back', () =>
      using(create, async ({ texts }) => {
        expect(await texts.put('src-1', LATIN, 'OPEN\nCafé', T0)).toBe(true)
        expect(await texts.find('src-1')).toEqual({
          sourceId: 'src-1',
          script: LATIN,
          text: 'OPEN\nCafé',
          readAt: T0,
        })
        expect(await texts.find('src-2')).toBeNull()
      }))

    it('replaces the text when the picture is read again with another script', () =>
      using(create, async ({ texts }) => {
        await texts.put('src-1', LATIN, 'Old', T0)
        await texts.put('src-1', GREEK, 'Νέο', T1)
        expect(await texts.find('src-1')).toEqual({
          sourceId: 'src-1',
          script: GREEK,
          text: 'Νέο',
          readAt: T1,
        })
      }))

    it('keeps nothing for a picture that is gone', () =>
      using(create, async ({ texts }) => {
        expect(await texts.put('gone', LATIN, 'Text', T0)).toBe(false)
        expect(await texts.find('gone')).toBeNull()
      }))

    it("lists the owner's pictures not read with a script, oldest first, and counts them", () =>
      using(create, async ({ texts }) => {
        await texts.put('src-2', LATIN, '', T0)
        await texts.put('src-3', GREEK, 'Three', T0)
        expect(await texts.waiting('ann', LATIN, 10)).toEqual([
          'src-1',
          'src-3',
        ])
        expect(await texts.waiting('ann', LATIN, 1)).toEqual(['src-1'])
        expect(await texts.countWaiting('ann', LATIN)).toBe(2)
        expect(await texts.waiting('ann', GREEK, 10)).toEqual([
          'src-1',
          'src-2',
        ])
        expect(await texts.countWaiting('bea', LATIN)).toBe(1)
      }))

    it('names each owner waiting with their own script, or the default', () =>
      using(create, async ({ texts }) => {
        await texts.setScript('bea', { script: GREEK, updatedAt: T0 }, null)
        const owners = await texts.ownersWaiting(LATIN)
        expect(
          owners.sort((a, b) => a.ownerId.localeCompare(b.ownerId)),
        ).toEqual([
          { ownerId: 'ann', script: LATIN },
          { ownerId: 'bea', script: GREEK },
        ])
        await texts.put('bea-1', GREEK, '', T0)
        for (const id of ['src-1', 'src-2', 'src-3'])
          await texts.put(id, LATIN, '', T0)
        expect(await texts.ownersWaiting(LATIN)).toEqual([])
      }))

    it('finds the pictures whose read text holds every word, whichever script read it, after those found by name', () =>
      using(create, async ({ texts, sources }) => {
        await texts.put('src-1', LATIN, 'Closed on Monday', T0)
        await texts.put('src-3', GREEK, 'Δευτέρα monday closed', T0)
        await texts.put('src-2', LATIN, 'Monday', T0)
        await texts.put('bea-1', LATIN, 'Closed Monday', T0)
        await sources.insert(
          source({
            id: 'named',
            fileName: 'closed-monday.png',
            contentHash: 'hash-named',
          }),
        )
        expect(
          await sources.matching('ann', ['monday', 'closed'], 'oldest'),
        ).toEqual([
          { id: 'named', by: MatchedBy.Name },
          { id: 'src-1', by: MatchedBy.Text },
          { id: 'src-3', by: MatchedBy.Text },
        ])
      }))

    it('remembers the script each person chose, and replaces it', () =>
      using(create, async ({ texts }) => {
        const greek = { script: GREEK, updatedAt: T0 }
        const latin = { script: LATIN, updatedAt: T1 }
        expect(await texts.scriptOf('ann')).toBeNull()
        expect(await texts.setScript('ann', greek, null)).toBe(true)
        expect(await texts.setScript('ann', latin, T0)).toBe(true)
        expect(await texts.scriptOf('ann')).toEqual(latin)
        expect(await texts.scriptOf('bea')).toBeNull()
      }))

    it('keeps only the first of two choices made on the same one', () =>
      using(create, async ({ texts }) => {
        const greek = { script: GREEK, updatedAt: T0 }
        const latin = { script: LATIN, updatedAt: T1 }
        expect(await texts.setScript('ann', greek, T1)).toBe(false)
        expect(await texts.setScript('ann', greek, null)).toBe(true)
        expect(await texts.setScript('ann', latin, null)).toBe(false)
        expect(await texts.setScript('ann', latin, T1)).toBe(false)
        expect(await texts.scriptOf('ann')).toEqual(greek)
      }))

    it("deletes a picture's text with the picture", () =>
      using(create, async ({ texts, sources }) => {
        await texts.put('src-1', LATIN, 'One', T0)
        await sources.delete('src-1')
        expect(await texts.find('src-1')).toBeNull()
      }))
  })
}
