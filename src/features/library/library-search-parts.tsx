import { Button } from '@/components/ui/button'

interface SimilarHeadingProps {
  fileName: string
  onShowAll: () => void
}

/** Above the images while they are those most like one (AI tools decision 83), with the way back to every image. */
export function SimilarHeading({
  fileName,
  onShowAll,
}: SimilarHeadingProps): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="min-w-0 truncate text-title-sm">Images like {fileName}</h2>
      <Button variant="secondary" size="sm" onClick={onShowAll}>
        Show all images
      </Button>
    </div>
  )
}

interface SearchNoticesProps {
  /** How many images cannot be found by meaning yet. */
  waiting: number
  /** Why meaning matches are missing, or null. */
  notice: string | null
  /** Why the search could not be done, or null. */
  error: string | null
}

function waitingText(count: number): string {
  return count === 1
    ? '1 image is still being prepared for search by meaning.'
    : `${count} images are still being prepared for search by meaning.`
}

/** What the library search says about itself: images still waiting to be worked out (AI tools decision 80), and why meaning matches are missing. */
export function SearchNotices({
  waiting,
  notice,
  error,
}: SearchNoticesProps): React.JSX.Element | null {
  if (waiting === 0 && notice === null && error === null) return null
  return (
    <div className="flex flex-col gap-1">
      {waiting > 0 && (
        <p role="status" className="text-body-md text-muted-foreground">
          {waitingText(waiting)}
        </p>
      )}
      {notice !== null && (
        <p role="status" className="text-body-md text-muted-foreground">
          {notice}
        </p>
      )}
      {error !== null && (
        <p role="alert" className="text-body-md text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
