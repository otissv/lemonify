import { RiArrowLeftSLine, RiArrowRightSLine } from '@remixicon/react'

import { Button } from '@/components/ui/button'
import type { Page } from '@/features/lists/list-query'

export type PagePlace = { after?: string; before?: string }

interface ListPagerProps {
  /** Names the pages, as in "Pages of documents". */
  label: string
  page: Pick<Page<unknown>, 'next' | 'previous'>
  onGoTo: (place: PagePlace) => void
}

/** The way to the pages before and after, or nothing when there is only one. */
export function ListPager({
  label,
  page: { next, previous },
  onGoTo,
}: ListPagerProps): React.JSX.Element | null {
  if (next === null && previous === null) return null

  function handlePrevious(): void {
    if (previous !== null) onGoTo({ before: previous })
  }

  function handleNext(): void {
    if (next !== null) onGoTo({ after: next })
  }

  return (
    <nav aria-label={label} className="flex justify-between gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={previous === null}
        onClick={handlePrevious}
      >
        <RiArrowLeftSLine aria-hidden="true" />
        Previous
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={next === null}
        onClick={handleNext}
      >
        Next
        <RiArrowRightSLine aria-hidden="true" />
      </Button>
    </nav>
  )
}
