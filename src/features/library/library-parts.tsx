import type { SourceSummary } from '@/features/documents/document'
import { sourceImageUrl } from '@/features/documents/image-urls'
import { cn } from '@/lib/utils'

const EMPTY = 'Your library is empty.'

/** The library page's tiles, the same size on every tab. */
export const LIBRARY_TILE_COLUMNS =
  'grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]'

interface LibraryGridProps {
  /** What the list holds, for assistive technology. */
  label?: string
  /** The columns, height and scrolling, which are the caller's. */
  className?: string
  /** Keys the grid as a whole answers, such as selecting every image. */
  onKeyDown?: (event: React.KeyboardEvent<HTMLUListElement>) => void
  children: React.ReactNode
}

/** The library's images as a grid of tiles; how many columns and how tall is up to the caller. */
export function LibraryGrid({
  label = 'Library',
  className,
  onKeyDown,
  children,
}: LibraryGridProps): React.JSX.Element {
  return (
    <ul
      aria-label={label}
      className={cn('grid content-start gap-3', className)}
      onKeyDown={onKeyDown}
    >
      {children}
    </ul>
  )
}

interface LibraryTileProps {
  className?: string
  children: React.ReactNode
}

/** One image of a `LibraryGrid`: what it shows (its picture, name and actions) comes from the caller. */
export function LibraryTile({
  className,
  children,
}: LibraryTileProps): React.JSX.Element {
  return (
    <li className={cn('relative flex min-w-0 flex-col gap-1', className)}>
      {children}
    </li>
  )
}

interface LibraryPictureProps {
  source: SourceSummary
  /** Says what a click does, such as "Choose cat.png". */
  label: string
  /** Whether the image is selected; leave it out where clicking does not select. */
  pressed?: boolean
  /** Given the click, so the caller can read Ctrl, Cmd and Shift. */
  onActivate: (event: React.MouseEvent<HTMLButtonElement>) => void
  /** Keys pressed on the picture, for a caller that does more than a click with them. */
  onKeyDown?: (event: React.KeyboardEvent<HTMLButtonElement>) => void
  onKeyUp?: (event: React.KeyboardEvent<HTMLButtonElement>) => void
}

/** An image's picture, as a button that does what the caller says. */
export function LibraryPicture({
  source,
  label,
  pressed,
  onActivate,
  onKeyDown,
  onKeyUp,
}: LibraryPictureProps): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={source.fileName}
      className={cn(
        'overflow-hidden rounded-md border-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        pressed ? 'border-primary' : 'border-border hover:border-foreground/40',
      )}
      onClick={onActivate}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      <img
        src={sourceImageUrl(source.id)}
        alt=""
        loading="lazy"
        className="aspect-square w-full bg-muted object-cover"
      />
    </button>
  )
}

/** The file name under a picture, cut short with an ellipsis when it does not fit. */
export function LibraryCaption({
  source,
}: {
  source: SourceSummary
}): React.JSX.Element {
  return <span className="truncate text-caption">{source.fileName}</span>
}

interface LibraryStatusProps {
  error: string | null
  empty: boolean
}

/** Why the library could not be listed or changed, or that it has no images. */
export function LibraryStatus({
  error,
  empty,
}: LibraryStatusProps): React.JSX.Element | null {
  if (error !== null) {
    return (
      <p role="alert" className="text-body-md text-destructive">
        {error}
      </p>
    )
  }
  if (!empty) return null
  return (
    <p role="status" className="text-body-md text-muted-foreground">
      {EMPTY}
    </p>
  )
}
