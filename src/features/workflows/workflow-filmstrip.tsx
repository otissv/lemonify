import { useCallback } from 'react'

import { Filmstrip, FilmstripItem } from '@/components/ui/filmstrip'
import { sourceImageUrl } from '@/features/documents/image-urls'
import { useShownInput } from '@/features/workflows/use-shown-input'
import { useUiStore } from '@/store/ui-store'

interface WorkflowFilmstripProps {
  workflowId: string
  inputs: ReadonlyArray<string>
  imageName: (sourceId: string) => string
  /** Takes an image out of the workflow's inputs. */
  onRemove: (sourceId: string) => void
}

/**
 * The workflow's input images along the bottom of its editor. The one chosen
 * is drawn in the Input layer of every node thumbnail and the preview; it is
 * only about the screen and is not saved. Removing one takes it out of the
 * inputs, as the Input images panel does.
 */
export function WorkflowFilmstrip({
  workflowId,
  inputs,
  imageName,
  onRemove,
}: WorkflowFilmstripProps): React.JSX.Element {
  const shown = useShownInput(workflowId)
  const chooseInput = useUiStore((state) => state.chooseInput)
  const handleSelect = useCallback(
    (sourceId: string): void => chooseInput(workflowId, sourceId),
    [workflowId, chooseInput],
  )

  return (
    <section aria-label="Filmstrip" className="shrink-0 border-t bg-background">
      {inputs.length === 0 ? (
        <p className="p-3 text-body-sm text-muted-foreground">
          No input images yet. Add them in the Input images node.
        </p>
      ) : (
        <Filmstrip label="Input images">
          {inputs.map((sourceId) => (
            <FilmstripItem
              key={sourceId}
              value={sourceId}
              label={imageName(sourceId)}
              imageUrl={sourceImageUrl(sourceId)}
              selected={sourceId === shown}
              onSelect={handleSelect}
              onRemove={onRemove}
            />
          ))}
        </Filmstrip>
      )}
    </section>
  )
}
