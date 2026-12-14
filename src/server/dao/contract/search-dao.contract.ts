import { describe, expect, it } from 'vitest'

import type { SearchDao } from '../search-dao.ts'
import type { SourceDao } from '../source-dao.ts'
import { source } from './library-dao.contract.ts'

export type SearchFixture = {
  search: SearchDao
  sources: SourceDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const MODEL = 'model-a'
const OTHER_MODEL = 'model-b'
const DIMENSIONS = 768
const T0 = '2026-01-01T00:00:00.000Z'

/** Unit-length numbers pointing mostly along `axis`, leaning toward `lean` by `amount`. */
function numbers(axis: number, lean = axis, amount = 0): Float32Array {
  const values = new Float32Array(DIMENSIONS)
  values[axis] = 1
  values[lean] = (values[lean] ?? 0) + amount
  const length = Math.hypot(...values)
  return values.map((value) => value / length)
}

async function setup(
  create: () => Promise<SearchFixture>,
): Promise<SearchFixture> {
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

/** What every SearchDao must do, run against the memory and Postgres ones. */
export function searchDaoContract(
  name: string,
  create: () => Promise<SearchFixture>,
): void {
  describe(`${name} SearchDao`, () => {
    it("keeps a picture's numbers and gives them back", async () => {
      const fixture = await setup(create)
      try {
        const kept = numbers(3, 4, 0.5)
        expect(await fixture.search.put('src-1', MODEL, kept, T0)).toBe(true)
        expect(await fixture.search.has('src-1', MODEL)).toBe(true)
        expect(await fixture.search.has('src-1', OTHER_MODEL)).toBe(false)
        const read = await fixture.search.numbersOf('src-1', MODEL)
        expect(read).toHaveLength(DIMENSIONS)
        expect(read?.[3]).toBeCloseTo(kept[3] ?? 0, 6)
        expect(read?.[4]).toBeCloseTo(kept[4] ?? 0, 6)
      } finally {
        await fixture.close()
      }
    })

    it('keeps the first numbers when a picture is worked out twice', async () => {
      const fixture = await setup(create)
      try {
        await fixture.search.put('src-1', MODEL, numbers(1), T0)
        expect(await fixture.search.put('src-1', MODEL, numbers(2), T0)).toBe(
          true,
        )
        expect(
          (await fixture.search.numbersOf('src-1', MODEL))?.[1],
        ).toBeCloseTo(1, 6)
      } finally {
        await fixture.close()
      }
    })

    it('keeps nothing for a picture that is gone', async () => {
      const fixture = await setup(create)
      try {
        expect(await fixture.search.put('gone', MODEL, numbers(1), T0)).toBe(
          false,
        )
        expect(await fixture.search.has('gone', MODEL)).toBe(false)
      } finally {
        await fixture.close()
      }
    })

    it('remembers a picture the model could not read, which is no longer waiting and never found', async () => {
      const fixture = await setup(create)
      try {
        expect(await fixture.search.put('src-1', MODEL, null, T0)).toBe(true)
        expect(await fixture.search.has('src-1', MODEL)).toBe(true)
        expect(await fixture.search.numbersOf('src-1', MODEL)).toBeNull()
        expect(await fixture.search.waiting('ann', MODEL, 10)).toEqual([
          'src-2',
          'src-3',
        ])
        expect(
          await fixture.search.nearest('ann', MODEL, numbers(1), 10),
        ).toEqual([])
      } finally {
        await fixture.close()
      }
    })

    it("lists the owner's pictures still waiting under the model, oldest first, and counts them", async () => {
      const fixture = await setup(create)
      try {
        await fixture.search.put('src-2', MODEL, numbers(1), T0)
        await fixture.search.put('src-1', OTHER_MODEL, numbers(1), T0)
        expect(await fixture.search.waiting('ann', MODEL, 10)).toEqual([
          'src-1',
          'src-3',
        ])
        expect(await fixture.search.waiting('ann', MODEL, 1)).toEqual(['src-1'])
        expect(await fixture.search.countWaiting('ann', MODEL)).toBe(2)
        expect(await fixture.search.countWaiting('bea', MODEL)).toBe(1)
        expect((await fixture.search.ownersWaiting(MODEL)).sort()).toEqual([
          'ann',
          'bea',
        ])
        await fixture.search.put('bea-1', MODEL, numbers(1), T0)
        expect(await fixture.search.ownersWaiting(MODEL)).toEqual(['ann'])
      } finally {
        await fixture.close()
      }
    })

    it("ranks the owner's pictures under the model by how close they are, best first, with their scores", async () => {
      const fixture = await setup(create)
      try {
        await fixture.search.put('src-1', MODEL, numbers(1, 2, 0.1), T0)
        await fixture.search.put('src-2', MODEL, numbers(2), T0)
        await fixture.search.put('src-3', MODEL, numbers(1, 2, 1), T0)
        await fixture.search.put('bea-1', MODEL, numbers(1), T0)
        await fixture.search.put('src-2', OTHER_MODEL, numbers(1), T0)
        const found = await fixture.search.nearest('ann', MODEL, numbers(1), 10)
        expect(found.map(({ sourceId }) => sourceId)).toEqual([
          'src-1',
          'src-3',
          'src-2',
        ])
        expect(found[0]?.score).toBeCloseTo(1 / Math.hypot(1, 0.1), 5)
        expect(found[2]?.score).toBeCloseTo(0, 5)
        const firstTwo = await fixture.search.nearest(
          'ann',
          MODEL,
          numbers(1),
          2,
        )
        expect(firstTwo).toHaveLength(2)
        const others = await fixture.search.nearest(
          'ann',
          MODEL,
          numbers(1),
          10,
          'src-1',
        )
        expect(others.map(({ sourceId }) => sourceId)).toEqual([
          'src-3',
          'src-2',
        ])
      } finally {
        await fixture.close()
      }
    })

    it("deletes a picture's numbers with the picture", async () => {
      const fixture = await setup(create)
      try {
        await fixture.search.put('src-1', MODEL, numbers(1), T0)
        await fixture.sources.delete('src-1')
        expect(await fixture.search.has('src-1', MODEL)).toBe(false)
        expect(
          await fixture.search.nearest('ann', MODEL, numbers(1), 10),
        ).toEqual([])
      } finally {
        await fixture.close()
      }
    })
  })
}
