import { RiFlowChart, RiImageLine, RiPaletteLine } from '@remixicon/react'
import { Link } from '@tanstack/react-router'

import type { SourceSummary } from '@/features/documents/document'
import type { ChosenImages } from '@/features/library/chosen-images'
import { imagesText } from '@/features/library/image-count'
import type { SourceUsage } from '@/features/library/use-source-usage'
import { formatSize } from '@/lib/format-size'
import type { LutUser } from '@/features/luts/lut-users'

const LINK_CLASS =
  'flex min-w-0 items-center gap-2 rounded-sm text-body-md text-link outline-none hover:text-link-active focus-visible:ring-[3px] focus-visible:ring-ring/50'

export function Fact({
  term,
  value,
}: {
  term: string
  value: string
}): React.JSX.Element {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="truncate text-right">{value}</dd>
    </div>
  )
}

/** One image's name, size in pixels, type and file size. */
export function ImageFacts({
  source,
}: {
  source: SourceSummary
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h2
        className="truncate text-title-md font-medium"
        title={source.fileName}
      >
        {source.fileName}
      </h2>
      <dl className="flex flex-col gap-1 text-body-md">
        <Fact term="Size" value={`${source.width} × ${source.height} px`} />
        <Fact term="Type" value={source.mediaType} />
        <Fact term="File size" value={formatSize(source.bytes)} />
      </dl>
    </div>
  )
}

/** How many images are selected, and their file sizes together when all are on screen. */
export function SelectionFacts({
  chosen: { count, items },
}: {
  chosen: ChosenImages
}): React.JSX.Element {
  let bytes = 0
  for (const image of items) bytes += image.bytes
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-title-md font-medium">
        {imagesText(count)} selected
      </h2>
      {items.length === count && (
        <dl className="flex flex-col gap-1 text-body-md">
          <Fact term="File size" value={formatSize(bytes)} />
        </dl>
      )}
    </div>
  )
}

function User({ user }: { user: LutUser }): React.JSX.Element {
  if (user.kind === 'lut') {
    return (
      <span className="flex min-w-0 items-center gap-2 text-body-md">
        <RiPaletteLine aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{user.name} (recipe)</span>
      </span>
    )
  }
  if (user.kind === 'document') {
    return (
      <Link to="/documents/$id" params={{ id: user.id }} className={LINK_CLASS}>
        <RiImageLine aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{user.name}</span>
      </Link>
    )
  }
  return (
    <Link to="/workflows/$id" params={{ id: user.id }} className={LINK_CLASS}>
      <RiFlowChart aria-hidden="true" className="size-4 shrink-0" />
      <span className="truncate">{user.name}</span>
    </Link>
  )
}

interface UsedByProps {
  usage: SourceUsage
  /** What is used, as the empty answer names it. */
  subject?: string
}

function UsedByBody({ usage, subject }: UsedByProps): React.JSX.Element {
  if (usage.state === 'loading') {
    return (
      <p className="text-body-md text-muted-foreground">
        Finding what uses it…
      </p>
    )
  }
  if (usage.state === 'failed') {
    return (
      <p role="alert" className="text-body-md text-destructive">
        {usage.error}
      </p>
    )
  }
  if (usage.users.length === 0) {
    return (
      <p className="text-body-md text-muted-foreground">
        Nothing uses this {subject}.
      </p>
    )
  }
  return (
    <ul aria-label="Used by" className="flex flex-col gap-1">
      {usage.users.map((user) => (
        <li key={`${user.kind}:${user.id}`}>
          <User user={user} />
        </li>
      ))}
    </ul>
  )
}

/** What uses an image or a LUT: the documents and workflows that do, each a link to it, and the LUTs whose recipe does. */
export function UsedBy({
  usage,
  subject = 'image',
}: UsedByProps): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-body-md font-medium">Used by</h3>
      <UsedByBody usage={usage} subject={subject} />
    </section>
  )
}
