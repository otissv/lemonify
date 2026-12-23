import type { Query, QueryClient } from '@tanstack/react-query'

import type { ListQuery, Page } from '@/features/lists/list-query'
import { changesSettled } from '@/lib/query-settled'

/** What the row of every list of things the person can edit has. */
export type ListRow = {
  id: string
  name: string
  /** Rises with each edit. */
  revision: number
  /** Rises when the name or the place in the list changes. */
  detailsRevision: number
  updatedAt: string
}

type Details = Pick<ListRow, 'name' | 'detailsRevision'>

/** `next` with the name of whichever is later: a rename and an edit are saved apart, so either answer can be behind on the other's part. */
export function withLatestName<T extends Details>(next: T, held: Details): T {
  if (next.detailsRevision >= held.detailsRevision) return next
  const { name, detailsRevision } = held
  return { ...next, name, detailsRevision }
}

function isOlder(row: ListRow, held: ListRow): boolean {
  return (
    row.detailsRevision < held.detailsRevision || row.revision < held.revision
  )
}

/** The latest of both: a rename and an edit are saved apart, so the answer to one can be behind on the other. */
function latestOf<TRow extends ListRow>(row: TRow, held: TRow): TRow {
  const edited = row.revision >= held.revision ? row : held
  const other = edited === row ? held : row
  const latest = withLatestName(edited, other)
  return row.updatedAt > held.updatedAt
    ? { ...latest, updatedAt: row.updatedAt }
    : { ...latest, updatedAt: held.updatedAt }
}

function isStart({ after, before }: ListQuery): boolean {
  return after === undefined && before === undefined
}

/** Whether what was changed last stands first. */
function isLatestFirst(asked: ListQuery): boolean {
  return asked.sort === 'changed' && asked.q === '' && isStart(asked)
}

type RowListsOptions<TRow> = {
  /** Names the lists in the query cache, such as `documents`. */
  name: string
  /** What a search of the list looks in. */
  searched: (row: TRow) => ReadonlyArray<string | undefined>
}

/**
 * The lists of one kind of thing in a tab's query cache, and how they follow
 * a change without being read again: every list held gets the row the server
 * answered with, and only a list whose order that may change is marked out of
 * date (decisions 4 and 7 of the server data to-do).
 */
export class RowLists<TRow extends ListRow, TQuery extends ListQuery> {
  /** Starts the key of every list; what was asked for comes after it. */
  readonly key: readonly [string, 'list']
  /** Names the changes to a name, a place or whether a thing exists, which are sent one at a time. */
  readonly detailsKey: readonly [string, 'details']
  readonly #searched: RowListsOptions<TRow>['searched']

  constructor({ name, searched }: RowListsOptions<TRow>) {
    this.key = [name, 'list']
    this.detailsKey = [name, 'details']
    this.#searched = searched
  }

  #askedOf(query: Query): TQuery {
    return query.queryKey[this.key.length] as TQuery
  }

  #held(client: QueryClient): ReadonlyArray<Query> {
    return client.getQueryCache().findAll({ queryKey: this.key })
  }

  /** Changes every list held that has a page, with what each was asked for. */
  change(
    client: QueryClient,
    change: (page: Page<TRow>, asked: TQuery) => Page<TRow>,
  ): void {
    for (const query of this.#held(client)) {
      const page = client.getQueryData<Page<TRow>>(query.queryKey)
      if (page === undefined) continue
      client.setQueryData(query.queryKey, change(page, this.#askedOf(query)))
    }
  }

  /** The row as this tab knows it, or undefined when no list holds it. */
  row(client: QueryClient, id: string): TRow | undefined {
    let newest: TRow | undefined
    for (const query of this.#held(client)) {
      const page = client.getQueryData<Page<TRow>>(query.queryKey)
      const row = page?.items.find((each) => each.id === id)
      if (row === undefined) continue
      if (newest === undefined || !isOlder(row, newest)) newest = row
    }
    return newest
  }

  /** Whether a row that changed so may now stand elsewhere in the list, or not be in it. */
  #mayMove({ q, sort }: TQuery, before: TRow, after: TRow): boolean {
    const renamed = before.name !== after.name
    if (q !== '') {
      const texts = this.#searched(after)
      return this.#searched(before).some((text, index) => text !== texts[index])
    }
    if (sort === 'name') return renamed
    return sort === 'changed' && before.updatedAt !== after.updatedAt
  }

  /** Puts a row the server answered with in every list that has it. A list it may stand elsewhere in is read again when it is next shown, not now. */
  put(client: QueryClient, row: TRow): void {
    for (const query of this.#held(client)) {
      const page = client.getQueryData<Page<TRow>>(query.queryKey)
      const before = page?.items.find(({ id }) => id === row.id)
      if (page === undefined || before === undefined) continue
      const after = latestOf(row, before)
      const asked = this.#askedOf(query)
      if (isLatestFirst(asked) && after.updatedAt > before.updatedAt) {
        const others = page.items.filter(({ id }) => id !== row.id)
        client.setQueryData(query.queryKey, {
          ...page,
          items: [after, ...others],
        })
        continue
      }
      const items = page.items.map((each) =>
        each.id === row.id ? after : each,
      )
      client.setQueryData(query.queryKey, { ...page, items })
      if (!this.#mayMove(asked, before, after)) continue
      void client.invalidateQueries({
        queryKey: query.queryKey,
        exact: true,
        refetchType: 'none',
      })
    }
  }

  /** Adds a row just made: first in the lists that start with the newest; the others are read again. */
  add(client: QueryClient, row: TRow): void {
    for (const query of this.#held(client)) {
      const page = client.getQueryData<Page<TRow>>(query.queryKey)
      const asked = this.#askedOf(query)
      const { q, sort, limit } = asked
      const isKnown =
        page !== undefined && isStart(asked) && q === '' && sort !== 'name'
      if (isKnown && page.items.length < limit) {
        client.setQueryData(query.queryKey, {
          ...page,
          items: [row, ...page.items],
        })
        continue
      }
      void client.invalidateQueries({ queryKey: query.queryKey, exact: true })
    }
  }

  /** Before a change is shown: a read that is under way would bring the old state back over it. */
  async startChange(client: QueryClient): Promise<void> {
    await client.cancelQueries({ queryKey: this.key })
  }

  /** After a change was saved or refused: reads the lists whose reading it stopped. */
  readUnread(client: QueryClient): Promise<void> {
    return client.refetchQueries({
      queryKey: this.key,
      type: 'active',
      predicate: ({ state }) => state.data === undefined || state.isInvalidated,
    })
  }

  /** The rows of the list on screen, in its order. */
  shown(client: QueryClient): ReadonlyArray<TRow> {
    const [found] = client.getQueriesData<Page<TRow>>({
      queryKey: this.key,
      type: 'active',
    })
    return found?.[1]?.items ?? []
  }

  /** One was edited somewhere else, so the lists by change are out of date. */
  edited(client: QueryClient): Promise<void> {
    return client.invalidateQueries({
      queryKey: this.key,
      predicate: (query) => this.#askedOf(query).sort === 'changed',
    })
  }

  /** Something else changed them: the lists are read again, once no change to them is still being sent, so a name being saved never goes back to the old one. */
  async changed(client: QueryClient): Promise<void> {
    await changesSettled(client, this.detailsKey)
    await client.invalidateQueries({ queryKey: this.key })
  }
}
