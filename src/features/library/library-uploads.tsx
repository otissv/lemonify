import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { UploadState } from '@/store/upload-store'
import type { UploadItem } from '@/store/upload-store'

const STATE_TEXT: Readonly<Record<UploadState, string>> = {
  [UploadState.Waiting]: 'Waiting',
  [UploadState.Uploading]: 'Uploading…',
  [UploadState.Done]: 'Uploaded',
  [UploadState.AlreadyThere]: 'Already in your library',
  [UploadState.Failed]: 'Failed',
}

function progressText(items: ReadonlyArray<UploadItem>): string {
  const count = (state: UploadState): number =>
    items.filter((item) => item.state === state).length
  const parts = [`${count(UploadState.Done)} of ${items.length} uploaded`]
  const there = count(UploadState.AlreadyThere)
  if (there > 0) parts.push(`${there} already in your library`)
  const failed = count(UploadState.Failed)
  if (failed > 0) parts.push(`${failed} failed`)
  return parts.join(', ')
}

function itemText(item: UploadItem): string {
  if (item.error !== undefined) return item.error
  if (item.state === UploadState.Uploading) {
    return `${STATE_TEXT[item.state]} ${item.percent ?? 0}%`
  }
  return STATE_TEXT[item.state]
}

function Upload({ item }: { item: UploadItem }): React.JSX.Element {
  return (
    <li className="flex flex-col gap-1">
      <span
        className={cn(
          'truncate text-caption',
          item.state === UploadState.Failed && 'text-destructive',
        )}
      >
        {item.fileName}: {itemText(item)}
      </span>
      {item.state === UploadState.Uploading && (
        <Progress
          value={item.percent ?? 0}
          aria-label={`Uploading ${item.fileName}`}
          className="h-1"
        />
      )}
    </li>
  )
}

interface LibraryUploadsProps {
  items: ReadonlyArray<UploadItem>
  onClearFinished: () => void
}

/** How the uploads are going: a count, then each file with how far it has got, how it went and why one failed. */
export function LibraryUploads({
  items,
  onClearFinished,
}: LibraryUploadsProps): React.JSX.Element | null {
  if (items.length === 0) return null
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p
          role="status"
          aria-label="Upload progress"
          className="flex-1 text-body-md"
        >
          {progressText(items)}
        </p>
        <Button variant="ghost" size="xs" onClick={onClearFinished}>
          Clear finished uploads
        </Button>
      </div>
      <ul aria-label="Uploads" className="flex flex-col gap-1">
        {items.map((item) => (
          <Upload key={item.key} item={item} />
        ))}
      </ul>
    </div>
  )
}
