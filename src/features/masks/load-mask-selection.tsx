import { DropdownButton } from '@/components/ui/dropdown-button'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu'
import type { SelectionShapeMode } from '@/features/painting/selection'

const MODE_LABELS: Readonly<Record<SelectionShapeMode, string>> = {
  new: 'New selection',
  add: 'Add to selection',
  subtract: 'Subtract from selection',
  intersect: 'Intersect with selection',
}

const MODES: ReadonlyArray<SelectionShapeMode> = [
  'new',
  'add',
  'subtract',
  'intersect',
]

/** A pixel layer a mask can be loaded onto as its selection. */
export interface SelectionTarget {
  id: string
  name: string
}

interface LoadMaskSelectionProps {
  /** The pixel layers the mask can be loaded onto, the most likely first. */
  layers: ReadonlyArray<SelectionTarget>
  /** Why the last load could not be made, or '' when it was. */
  notice: string
  onLoad: (layerId: string, mode: SelectionShapeMode) => void
}

interface ModeItemProps {
  layer: SelectionTarget
  mode: SelectionShapeMode
  named: boolean
  onLoad: LoadMaskSelectionProps['onLoad']
}

function ModeItem({
  layer,
  mode,
  named,
  onLoad,
}: ModeItemProps): React.JSX.Element {
  function handleSelect(): void {
    onLoad(layer.id, mode)
  }

  const label = MODE_LABELS[mode]
  return (
    <DropdownMenuItem
      onSelect={handleSelect}
      aria-label={named ? `${layer.name}: ${label}` : label}
    >
      {label}
    </DropdownMenuItem>
  )
}

/**
 * Loads a mask as the selection of a pixel layer (Load mask as selection,
 * masks decision 16), as a new selection or joined to the one there is, as
 * Photoshop's Load Selection does. With several pixel layers each is named.
 */
export function LoadMaskSelection({
  layers,
  notice,
  onLoad,
}: LoadMaskSelectionProps): React.JSX.Element | null {
  if (layers.length === 0) return null
  const named = layers.length > 1
  return (
    <div className="flex flex-col gap-1">
      <DropdownButton label="Load as selection">
        {layers.map((layer) => (
          <DropdownMenuGroup key={layer.id} aria-label={layer.name}>
            {named && <DropdownMenuLabel>{layer.name}</DropdownMenuLabel>}
            {MODES.map((mode) => (
              <ModeItem
                key={mode}
                layer={layer}
                mode={mode}
                named={named}
                onLoad={onLoad}
              />
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownButton>
      <p role="status" className="text-caption text-muted-foreground">
        {notice}
      </p>
    </div>
  )
}
