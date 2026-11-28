import { formatSize } from '@/lib/format-size'
import { RiCloseLine } from '@remixicon/react'
import { useEffect } from 'react'

import { Button } from '@/components/ui/button'
import type { SourceSummary } from '@/features/documents/document'
import {
  SourcesStatus,
  sourceFileName,
  useLibraryStore,
} from '@/store/library-store'
import { ImagePicker } from '@/features/workflows/fields/image-picker'

interface InputSourcesPanelProps {
  sourceIds: ReadonlyArray<string>
  onAdd: (sourceIds: ReadonlyArray<string>) => void
  onRemove: (sourceId: string) => void
}

/** The images the workflow runs on: upload more, or add recent or library images from the menu beside the upload button. */
export function InputSourcesPanel({
  sourceIds,
  onAdd,
  onRemove,
}: InputSourcesPanelProps): React.JSX.Element {
  const sources = useLibraryStore((state) => state.sources)
  const status = useLibraryStore((state) => state.status)
  const error = useLibraryStore((state) => state.error)
  const load = useLibraryStore((state) => state.load)

  useEffect(() => {
    if (status === SourcesStatus.Idle) void load()
  }, [status, load])

  function handlePick(sourceId: string): void {
    onAdd([sourceId])
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <p className="text-body-md text-muted-foreground">
        The images this workflow runs on. Choose as many as you like to process
        them together.
      </p>
      <ImagePicker
        label="Input images"
        uploadLabel="Add images…"
        onPick={handlePick}
      />
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
      <ChosenList sourceIds={sourceIds} sources={sources} onRemove={onRemove} />
    </div>
  )
}

interface ChosenListProps {
  sourceIds: ReadonlyArray<string>
  sources: ReadonlyArray<SourceSummary>
  onRemove: (sourceId: string) => void
}

function ChosenList({
  sourceIds,
  sources,
  onRemove,
}: ChosenListProps): React.JSX.Element {
  if (sourceIds.length === 0) {
    return <p className="text-caption text-muted-foreground">No images yet.</p>
  }
  return (
    <ul aria-label="Images" className="flex flex-col">
      {sourceIds.map((id) => {
        const name = sourceFileName(sources, id)
        const source = sources.find((candidate) => candidate.id === id)
        return (
          <li key={id} className="flex items-center justify-between gap-2 py-1">
            <span className="min-w-0">
              <span className="block truncate text-body-md">{name}</span>
              {source && (
                <span className="text-caption text-muted-foreground">
                  {formatSize(source.bytes)}
                </span>
              )}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${name}`}
              onClick={() => onRemove(id)}
            >
              <RiCloseLine aria-hidden="true" />
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
