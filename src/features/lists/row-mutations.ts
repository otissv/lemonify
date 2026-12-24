import { mutationOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type { ListQuery } from '@/features/lists/list-query'
import type { ListRow, RowLists } from '@/features/lists/row-lists'
import { placeOf, placed, withoutRow } from '@/features/lists/row-order'
import type { RowPlace } from '@/features/lists/row-order'
import type { NamedItem } from '@/features/pipeline/named-item'
import { forgetItem } from '@/store/forget-item'
import { usePipelineStore } from '@/store/pipeline-store'

export type Rename<TRow> = { row: TRow; name: string }
export type Removal<TRow> = { row: TRow }

type RowChanges<TRow extends ListRow, TQuery extends ListQuery> = {
  lists: RowLists<TRow, TQuery>
  kind: NamedItem['kind']
  rename: (
    id: string,
    details: { detailsRevision: number; name: string },
  ) => Promise<TRow>
  remove: (id: string) => Promise<void>
}

/** Changes to a list are sent one at a time, so each names the revision the one before it left. */
export function oneAtATime<TRow extends ListRow, TQuery extends ListQuery>({
  detailsKey,
}: RowLists<TRow, TQuery>) {
  return { mutationKey: detailsKey, scope: { id: detailsKey.join('.') } }
}

/** The revision a change to the row is made on, once the changes before it are saved. An open item may be in no list. */
export function detailsRevisionOf<
  TRow extends ListRow,
  TQuery extends ListQuery,
>(client: QueryClient, lists: RowLists<TRow, TQuery>, row: TRow): number {
  const session = usePipelineStore.getState().sessions[row.id]
  const open = session?.kind === 'recipe' ? undefined : session?.confirmed
  return (lists.row(client, row.id) ?? open ?? row).detailsRevision
}

/** Shows the new name at once; a refused name goes back to the one before (decision 6 of the server data to-do). */
export function renameRowOptions<
  TRow extends ListRow,
  TQuery extends ListQuery,
>(client: QueryClient, { lists, kind, rename }: RowChanges<TRow, TQuery>) {
  function show(id: string, from: string, to: string): void {
    lists.change(client, (page) => ({
      ...page,
      items: page.items.map((item) =>
        item.id === id && item.name === from ? { ...item, name: to } : item,
      ),
    }))
  }

  return mutationOptions({
    ...oneAtATime(lists),
    mutationFn: ({ row, name }: Rename<TRow>) =>
      rename(row.id, {
        detailsRevision: detailsRevisionOf(client, lists, row),
        name,
      }),
    onMutate: async ({ row, name }) => {
      await lists.startChange(client)
      const from = lists.row(client, row.id)?.name ?? row.name
      show(row.id, from, name)
      return { from }
    },
    onSuccess: (saved, { name }) => {
      const later = lists.row(client, saved.id)?.name
      lists.put(client, saved)
      // A name given since is still waiting to be saved.
      if (later !== undefined && later !== name) show(saved.id, name, later)
      const store = usePipelineStore.getState()
      store.saveDetails(saved)
      store.renameUsed({ kind, id: saved.id, name: saved.name })
    },
    onError: (_error, { row, name }, shown) => {
      if (shown !== undefined) show(row.id, name, shown.from)
    },
    onSettled: () => lists.readUnread(client),
  })
}

/** Takes the row out of the lists at once, and puts it back when it may not be deleted. */
export function deleteRowOptions<
  TRow extends ListRow,
  TQuery extends ListQuery,
>(client: QueryClient, { lists, remove }: RowChanges<TRow, TQuery>) {
  return mutationOptions({
    ...oneAtATime(lists),
    mutationFn: ({ row }: Removal<TRow>) => remove(row.id),
    onMutate: async ({ row }) => {
      await lists.startChange(client)
      const places = new Map<string, RowPlace | undefined>()
      lists.change(client, (page, asked) => {
        if (!page.items.some(({ id }) => id === row.id)) return page
        places.set(JSON.stringify(asked), placeOf(page.items, row.id))
        return { ...page, items: withoutRow(page.items, row.id) }
      })
      return { places }
    },
    onSuccess: (_nothing, { row }) => {
      forgetItem(client, row.id)
    },
    onError: (_error, { row }, shown) => {
      lists.change(client, (page, asked) => {
        const key = JSON.stringify(asked)
        if (!shown?.places.has(key)) return page
        const place = shown.places.get(key)
        const items =
          place === undefined
            ? [...page.items, row]
            : [...placed(page.items, row, place)]
        return { ...page, items }
      })
    },
    onSettled: () => lists.readUnread(client),
  })
}
