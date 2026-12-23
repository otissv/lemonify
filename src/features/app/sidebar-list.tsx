import { Button } from '@/components/ui/button'
import { SidebarGroup } from '@/components/ui/sidebar'
import { Skeleton } from '@/components/ui/skeleton'
import { ListPager } from '@/features/lists/list-pager'
import type { Page } from '@/features/lists/list-query'
import { ListSearch } from '@/features/lists/list-search'
import { ListSort } from '@/features/lists/list-sort'
import type { ListControls } from '@/features/lists/use-list-params'
import { errorMessage } from '@/lib/error-message'

interface SidebarListProps<TSort extends string> {
  /** What the things listed are called, as in "Search images". */
  plural: string
  sortNames: Readonly<Record<TSort, string>>
  controls: ListControls<TSort>
  /** The page the address asks for. */
  result: {
    data: Page<unknown> | undefined
    error: Error | null
    isPending: boolean
  }
  /** Shown in place of everything while there is nothing to list or search. */
  empty?: React.ReactNode
  /** The rows of the page, and what belongs with them. */
  children: React.ReactNode
}

/** A list in the sidebar, a page at a time, searched and sorted as the address says, around the rows it is given. */
export function SidebarList<TSort extends string>({
  plural,
  sortNames,
  controls: { params, setSearch, setSort, goTo },
  result: { data, error, isPending },
  empty,
  children,
}: SidebarListProps<TSort>): React.JSX.Element {
  const { q = '', sort, after, before } = params
  const isSearch = q.trim() !== ''
  const isFirstPage = after === undefined && before === undefined
  const isEmpty = data?.items.length === 0

  function handleFirstPage(): void {
    goTo({})
  }

  if (isEmpty && !isSearch && isFirstPage) {
    return <SidebarGroup className="px-2 py-4">{empty}</SidebarGroup>
  }

  return (
    <SidebarGroup className="gap-3 px-2 py-4">
      <div className="flex flex-col gap-2 px-2">
        <ListSearch label={`Search ${plural}`} value={q} onSearch={setSearch} />
        <ListSort
          label={`Sort ${plural}`}
          value={sort}
          names={sortNames}
          onSort={setSort}
        />
      </div>
      {isPending && <Skeleton aria-hidden="true" className="mx-2 h-8" />}
      {error && (
        <p role="alert" className="px-2 text-body-md text-destructive">
          {errorMessage(error, `Your ${plural} could not be loaded.`)}
        </p>
      )}
      {isEmpty && (
        <p role="status" className="px-2 text-body-md text-muted-foreground">
          {isSearch
            ? `No ${plural} match “${q.trim()}”.`
            : `There are no ${plural} on this page.`}
        </p>
      )}
      {children}
      {data && (
        <ListPager label={`Pages of ${plural}`} page={data} onGoTo={goTo} />
      )}
      {!isFirstPage && (error || isEmpty) && (
        <Button variant="secondary" size="sm" onClick={handleFirstPage}>
          Show the first page
        </Button>
      )}
    </SidebarGroup>
  )
}

/** Around the item on screen when the rows beside it leave it out, on another page or by a search, so it is always at hand. */
export function OpenNow({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section aria-label="Open now" className="flex flex-col gap-1">
      <h3 className="px-2 text-caption text-muted-foreground">Open now</h3>
      {children}
    </section>
  )
}
