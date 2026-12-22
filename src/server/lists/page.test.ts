// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { listQuerySchema } from '@/features/lists/list-query'
import type { Page } from '@/features/lists/list-query'

import { pageItems } from '../dao/memory/page-rows.ts'
import { pageRows } from '../dao/postgres/page-rows.ts'
import { createTestDatabase } from '../testing/test-database.ts'
import { pageOf } from './page.ts'
import type { PageRequest } from './page.ts'

type Item = { id: string; size: number }

/** Two pairs share a size, so the id has to decide between them. */
const ITEMS: Item[] = [
  { id: 'a', size: 3 },
  { id: 'b', size: 1 },
  { id: 'c', size: 3 },
  { id: 'd', size: 2 },
  { id: 'e', size: 1 },
]
const SMALLEST_FIRST = ['b', 'e', 'd', 'a', 'c']
const LARGEST_FIRST = ['c', 'a', 'd', 'e', 'b']

const schema = listQuerySchema(['smallest', 'largest'])

type Find = (request: PageRequest) => Promise<Item[]>

function pagesFrom(find: Find) {
  return (input: object): Promise<Page<Item>> => {
    const query = schema.parse(input)
    return pageOf(query, {
      descending: query.sort === 'largest',
      find,
      positionOf: ({ id, size }) => ({ key: size, id }),
    })
  }
}

function idsOf({ items }: Page<Item>): string[] {
  return items.map(({ id }) => id)
}

function pageContract(
  name: string,
  open: () => Promise<{
    find: Find
    close: () => Promise<void>
  }>,
): void {
  describe(`a paged list: ${name}`, () => {
    let page: ReturnType<typeof pagesFrom>
    let close: () => Promise<void>

    beforeAll(async () => {
      const opened = await open()
      page = pagesFrom(opened.find)
      close = opened.close
    })

    afterAll(async () => {
      await close()
    })

    it.each([
      ['smallest', SMALLEST_FIRST],
      ['largest', LARGEST_FIRST],
    ])(
      'gives every item once, forwards and back, %s first',
      async (sort, all) => {
        const seen: string[] = []
        let current = await page({ sort, limit: 2 })
        expect(current.previous).toBeNull()
        seen.push(...idsOf(current))
        while (current.next !== null) {
          current = await page({ sort, limit: 2, after: current.next })
          seen.push(...idsOf(current))
        }
        expect(seen).toEqual(all)

        const back = [...idsOf(current)]
        while (current.previous !== null) {
          current = await page({ sort, limit: 2, before: current.previous })
          back.unshift(...idsOf(current))
        }
        expect(back).toEqual(all)
      },
    )

    it('has nothing beside a page that holds everything', async () => {
      const all = await page({ limit: 5 })
      expect(idsOf(all)).toEqual(SMALLEST_FIRST)
      expect(all).toMatchObject({ next: null, previous: null })
    })
  })
}

pageContract('memory', async () => ({
  find: async (request) =>
    pageItems(ITEMS, ({ id, size }) => ({ key: size, id }), request),
  close: async () => {},
}))

pageContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  await database.schema.createTable('things', (table) => {
    table.text('id').primary()
    table.integer('size').notNullable()
  })
  await database('things').insert(ITEMS)
  return {
    find: (request) =>
      pageRows<Item>(database('things'), { key: 'size', id: 'id' }, request),
    close,
  }
})

describe('a cursor', () => {
  const page = pagesFrom(async (request) =>
    pageItems(ITEMS, ({ id, size }) => ({ key: size, id }), request),
  )

  it('keeps its place when items are added and deleted around it', async () => {
    let items = ITEMS
    const live = pagesFrom(async (request) =>
      pageItems(items, ({ id, size }) => ({ key: size, id }), request),
    )
    const first = await live({ limit: 2 })
    expect(idsOf(first)).toEqual(['b', 'e'])
    items = [{ id: 'new', size: 0 }, ...ITEMS.filter(({ id }) => id !== 'e')]
    const second = await live({ limit: 2, after: first.next })
    expect(idsOf(second)).toEqual(['d', 'a'])
  })

  it('belongs to one search and order', async () => {
    const { next } = await page({ limit: 2 })
    for (const other of [{ sort: 'largest' }, { q: 'cat' }]) {
      await expect(page({ ...other, after: next })).rejects.toMatchObject({
        code: 'invalid_cursor',
        field: 'after',
      })
    }
  })

  it.each(['nonsense', '!!', 'e30', 'W10'])('refuses %j', async (before) => {
    await expect(page({ before })).rejects.toMatchObject({
      code: 'invalid_cursor',
      field: 'before',
    })
  })
})

describe('what a list takes', () => {
  it('fills in the first order and a page size', () => {
    expect(schema.parse({})).toEqual({ q: '', sort: 'smallest', limit: 50 })
    expect(schema.parse({ q: ' cat ', limit: '10' })).toMatchObject({
      q: 'cat',
      limit: 10,
    })
  })

  it.each([
    { sort: 'newest' },
    { limit: 0 },
    { limit: 101 },
    { q: 'x'.repeat(201) },
    { after: 'a', before: 'b' },
  ])('refuses %j', (input) => {
    expect(schema.safeParse(input).success).toBe(false)
  })
})
