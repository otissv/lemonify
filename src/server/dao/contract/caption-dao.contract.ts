import { describe, expect, it } from 'vitest'

import { MatchedBy } from '@/features/sources/search-match'
import { CaptionAuthor } from '@/features/sources/caption'

import { CaptionWrite } from '../caption-dao.ts'
import type { CaptionDao } from '../caption-dao.ts'
import type { SourceDao } from '../source-dao.ts'
import { source } from './library-dao.contract.ts'

export type CaptionFixture = {
  captions: CaptionDao
  sources: SourceDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const MODEL = 'model-a'
const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-01-02T00:00:00.000Z'

async function setup(
  create: () => Promise<CaptionFixture>,
): Promise<CaptionFixture> {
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
  create: () => Promise<CaptionFixture>,
  test: (fixture: CaptionFixture) => Promise<void>,
): Promise<void> {
  const fixture = await setup(create)
  try {
    await test(fixture)
  } finally {
    await fixture.close()
  }
}

/** What every CaptionDao must do, run against the memory and Postgres ones. */
export function captionDaoContract(
  name: string,
  create: () => Promise<CaptionFixture>,
): void {
  describe(`${name} CaptionDao`, () => {
    it("keeps the model's caption and gives it back", () =>
      using(create, async ({ captions }) => {
        expect(
          await captions.putModel('src-1', MODEL, 'A red bridge.', T0),
        ).toBe(true)
        expect(await captions.find('src-1')).toEqual({
          sourceId: 'src-1',
          text: 'A red bridge.',
          writtenBy: CaptionAuthor.Model,
          model: MODEL,
          updatedAt: T0,
        })
        expect(await captions.find('src-2')).toBeNull()
      }))

    it('keeps the first caption when a picture is captioned twice', () =>
      using(create, async ({ captions }) => {
        await captions.putModel('src-1', MODEL, 'First.', T0)
        expect(await captions.putModel('src-1', MODEL, 'Second.', T1)).toBe(
          true,
        )
        expect((await captions.find('src-1'))?.text).toBe('First.')
      }))

    it("keeps a person's caption over the model's, and the model never writes over it", () =>
      using(create, async ({ captions }) => {
        await captions.putModel('src-1', MODEL, 'A bridge.', T0)
        expect(
          await captions.write('src-1', 'The Golden Gate in fog.', T1, null),
        ).toBe(CaptionWrite.Written)
        await captions.putModel('src-1', MODEL, 'A bridge again.', T1)
        expect(await captions.find('src-1')).toEqual({
          sourceId: 'src-1',
          text: 'The Golden Gate in fog.',
          writtenBy: CaptionAuthor.Person,
          model: null,
          updatedAt: T1,
        })
        expect(
          await captions.write('src-2', 'Before the model.', T1, null),
        ).toBe(CaptionWrite.Written)
        expect((await captions.find('src-2'))?.writtenBy).toBe(
          CaptionAuthor.Person,
        )
      }))

    it('keeps nothing for a picture that is gone', () =>
      using(create, async ({ captions }) => {
        expect(await captions.putModel('gone', MODEL, 'Text.', T0)).toBe(false)
        expect(await captions.write('gone', 'Text.', T0, null)).toBe(
          CaptionWrite.Gone,
        )
        expect(await captions.find('gone')).toBeNull()
      }))

    it('remembers a picture the model could not caption, which is no longer waiting', () =>
      using(create, async ({ captions }) => {
        expect(await captions.putModel('src-1', MODEL, null, T0)).toBe(true)
        expect((await captions.find('src-1'))?.text).toBeNull()
        expect(await captions.waiting('ann', 10)).toEqual(['src-2', 'src-3'])
      }))

    it("lists the owner's pictures still waiting, oldest first, and counts them", () =>
      using(create, async ({ captions }) => {
        await captions.putModel('src-2', MODEL, 'Two.', T0)
        expect(await captions.waiting('ann', 10)).toEqual(['src-1', 'src-3'])
        expect(await captions.waiting('ann', 1)).toEqual(['src-1'])
        expect(await captions.countWaiting('ann')).toBe(2)
        expect(await captions.countWaiting('bea')).toBe(1)
        expect((await captions.ownersWaiting()).sort()).toEqual(['ann', 'bea'])
        await captions.write('bea-1', 'Bea.', T0, null)
        expect(await captions.ownersWaiting()).toEqual(['ann'])
      }))

    it("replaces a person's caption only from the one it was made on", () =>
      using(create, async ({ captions }) => {
        await captions.write('src-1', 'First.', T0, null)
        expect(await captions.write('src-1', 'Lost.', T1, null)).toBe(
          CaptionWrite.OutOfDate,
        )
        expect(await captions.write('src-1', 'Lost.', T1, T1)).toBe(
          CaptionWrite.OutOfDate,
        )
        expect(await captions.write('src-1', 'Second.', T1, T0)).toBe(
          CaptionWrite.Written,
        )
        expect((await captions.find('src-1'))?.text).toBe('Second.')
      }))

    it('finds the pictures whose name or caption holds every word, name matches first, each group in the order asked for', () =>
      using(create, async ({ captions, sources }) => {
        const named = [
          source({ id: 'b10', fileName: 'Red Bridge 10.png' }),
          source({ id: 'b2', fileName: 'red bridge 2.png' }),
        ]
        for (const each of named) {
          await sources.insert({ ...each, contentHash: `hash-${each.id}` })
        }
        await captions.putModel('src-1', MODEL, 'A bridge, painted red.', T0)
        await captions.putModel('src-3', MODEL, 'A RED car on a bridge.', T0)
        await captions.putModel('src-2', MODEL, 'A bridge.', T0)
        await captions.putModel('b2', MODEL, 'A red bridge.', T0)
        await captions.putModel('bea-1', MODEL, 'A red bridge.', T0)

        const found = await sources.matching('ann', ['RED', 'bridge'], 'name')
        expect(found.map(({ by }) => by)).toEqual([
          MatchedBy.Name,
          MatchedBy.Name,
          MatchedBy.Caption,
          MatchedBy.Caption,
        ])
        expect(found.slice(0, 2).map(({ id }) => id)).toEqual(['b2', 'b10'])
        const newest = await sources.matching('ann', ['red'], 'newest')
        expect(newest.slice(2).map(({ id }) => id)).toEqual(['src-3', 'src-1'])
        expect(await sources.matching('ann', ['100%'], 'newest')).toEqual([])
        expect(await sources.matching('ann', [], 'newest')).toHaveLength(5)
      }))

    it("deletes a picture's caption with the picture", () =>
      using(create, async ({ captions, sources }) => {
        await captions.putModel('src-1', MODEL, 'One.', T0)
        await sources.delete('src-1')
        expect(await captions.find('src-1')).toBeNull()
      }))
  })
}
