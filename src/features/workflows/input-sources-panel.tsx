import { formatSize } from '@/lib/format-size'
import { RiCloseLine } from '@remixicon/react'

import { Button } from '@/components/ui/button'
import { UNKNOWN_IMAGE, useImages } from '@/features/sources/use-images'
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
      <ChosenList sourceIds={sourceIds} onRemove={onRemove} />
    </div>
  )
}

interface ChosenListProps {
  sourceIds: ReadonlyArray<string>
  onRemove: (sourceId: string) => void
}

function ChosenList({
  sourceIds,
  onRemove,
}: ChosenListProps): React.JSX.Element {
  const images = useImages(sourceIds)
  if (sourceIds.length === 0) {
    return <p className="text-caption text-muted-foreground">No images yet.</p>
  }
  return (
    <ul aria-label="Images" className="flex flex-col">
      {sourceIds.map((id) => {
        const source = images[id]
        const name = source?.fileName ?? UNKNOWN_IMAGE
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
