import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { resultDownloadUrl } from '@/features/documents/image-urls'
import { ListPager } from '@/features/lists/list-pager'
import type { PagePlace } from '@/features/lists/list-pager'
import type { ResultView } from '@/features/results/result'
import {
  clearUnusedOptions,
  deleteResultOptions,
  resultListQuery,
  resultUsageQuery,
} from '@/features/results/results-queries'
import { errorMessage } from '@/lib/error-message'

interface ResultsPanelProps {
  documentId: string
}

const KIND_LABELS: Readonly<Record<ResultView['kind'], string>> = {
  'ai-step': 'AI step',
  export: 'Export',
  'run-item': 'Workflow',
}

const PAGE_SIZE = 20
const LOAD_FAILED = 'The results could not be listed.'
const DELETE_FAILED = 'The result could not be deleted.'
const CLEAR_FAILED = 'The unused results could not be cleared.'
const BYTES_PER_MEGABYTE = 1_000_000
const DECIMALS = 1

function megabytes(bytes: number): string {
  return `${(bytes / BYTES_PER_MEGABYTE).toFixed(DECIMALS)} MB`
}

function clearedNotice(removed: number): string {
  if (removed === 0) return 'No unused AI results.'
  return `Removed ${removed} unused AI ${removed === 1 ? 'result' : 'results'}.`
}

function ResultRow({
  result,
  onDelete,
}: {
  result: ResultView
  onDelete: (result: ResultView) => void
}): React.JSX.Element {
  function handleDelete(): void {
    onDelete(result)
  }

  return (
    <li className="flex items-center justify-between gap-2">
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-body-md">{result.fileName}</span>
        <span className="text-caption text-muted-foreground">
          {KIND_LABELS[result.kind]} · {megabytes(result.bytes)}
        </span>
      </span>
      <span className="flex shrink-0 gap-1">
        <Button asChild variant="secondary" size="xs">
          <a
            href={resultDownloadUrl(result.id)}
            download={result.fileName}
            aria-label={`Download ${result.fileName}`}
          >
            Download
          </a>
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Delete ${result.fileName}`}
          onClick={handleDelete}
        >
          Delete
        </Button>
      </span>
    </li>
  )
}

function DocumentResults({ documentId }: ResultsPanelProps): React.JSX.Element {
  const client = useQueryClient()
  const [place, setPlace] = useState<PagePlace>({})
  const { data: page, error } = useQuery({
    ...resultListQuery({ documentId, limit: PAGE_SIZE, ...place }),
    placeholderData: keepPreviousData,
  })
  const { data: usage } = useQuery(resultUsageQuery)
  const remove = useMutation(deleteResultOptions(client))
  const clear = useMutation(clearUnusedOptions(client))
  const isEmpty =
    page !== undefined &&
    page.items.length === 0 &&
    page.next === null &&
    page.previous === null
  const problem =
    (remove.error && errorMessage(remove.error, DELETE_FAILED)) ??
    (clear.error && errorMessage(clear.error, CLEAR_FAILED)) ??
    (error && errorMessage(error, LOAD_FAILED))

  function handleDelete(result: ResultView): void {
    clear.reset()
    remove.mutate(result)
  }

  function handleClear(): void {
    remove.reset()
    clear.mutate(documentId, { onSuccess: () => setPlace({}) })
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      {isEmpty && (
        <p role="status" className="text-body-md text-muted-foreground">
          Nothing is kept for this image yet. AI steps and exports appear here.
        </p>
      )}
      <ul aria-label="Results" className="flex flex-col gap-2">
        {page?.items.map((result) => (
          <ResultRow key={result.id} result={result} onDelete={handleDelete} />
        ))}
      </ul>
      {page && (
        <ListPager label="Pages of results" page={page} onGoTo={setPlace} />
      )}
      <Button
        variant="secondary"
        size="sm"
        disabled={clear.isPending}
        onClick={handleClear}
      >
        Clear unused AI results
      </Button>
      {usage && (
        <p className="text-caption text-muted-foreground">
          {megabytes(usage.usedBytes)} of {megabytes(usage.maxBytes)} used
        </p>
      )}
      {clear.data && (
        <p role="status" className="text-caption text-muted-foreground">
          {clearedNotice(clear.data.removed)}
        </p>
      )}
      {problem && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}

/** The AI results and exports kept for a document: download or delete them, and clear the AI results its pipeline no longer uses. */
export function ResultsPanel({
  documentId,
}: ResultsPanelProps): React.JSX.Element {
  return <DocumentResults key={documentId} documentId={documentId} />
}
