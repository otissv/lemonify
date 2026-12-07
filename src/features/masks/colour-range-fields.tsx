import { RiAddLine, RiCloseLine } from '@remixicon/react'
import { useCallback, useId } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MAX_FUZZINESS, MAX_RANGE_COLOURS } from '@/features/masks/colour-range'
import type { ColourRange } from '@/features/masks/colour-range'
import { PaintColour } from '@/features/painting/brush-options'

/** What a new Color Range starts from, and the colour a new sample starts at. */
export const NEW_COLOUR = '#ffffff'

interface ColourRowProps {
  index: number
  colour: string
  removable: boolean
  onColour: (index: number, colour: string) => void
  onRemove: (index: number) => void
}

/** One sampled colour, as the colour control every colour uses, so it can be typed, chosen or picked from the picture with the eyedropper. */
function ColourRow({
  index,
  colour,
  removable,
  onColour,
  onRemove,
}: ColourRowProps): React.JSX.Element {
  const handleColour = useCallback(
    ({ colour: picked }: { colour: string }): void => {
      onColour(index, picked)
    },
    [index, onColour],
  )
  const handleRemove = useCallback((): void => {
    onRemove(index)
  }, [index, onRemove])
  return (
    <li className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <PaintColour
          hex={colour}
          label={`Colour ${index + 1}`}
          onChange={handleColour}
        />
      </div>
      {removable && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove colour ${index + 1}`}
          onClick={handleRemove}
        >
          <RiCloseLine aria-hidden="true" className="size-4" />
        </Button>
      )}
    </li>
  )
}

interface ColourRangeFieldsProps {
  value: ColourRange
  onChange: (range: ColourRange) => void
}

/** Color Range's sampled colours, one to eight, and its fuzziness (masks decision 13); the same for a selection and a mask. */
export function ColourRangeFields({
  value,
  onChange,
}: ColourRangeFieldsProps): React.JSX.Element {
  const fuzzinessId = useId()
  const handleColour = useCallback(
    (index: number, colour: string): void => {
      const colours = [...value.colours]
      colours[index] = colour
      onChange({ ...value, colours })
    },
    [value, onChange],
  )
  const handleRemove = useCallback(
    (index: number): void => {
      onChange({
        ...value,
        colours: value.colours.filter((_colour, at) => at !== index),
      })
    },
    [value, onChange],
  )
  const handleAdd = useCallback((): void => {
    onChange({ ...value, colours: [...value.colours, NEW_COLOUR] })
  }, [value, onChange])
  const handleFuzziness = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>): void => {
      onChange({ ...value, fuzziness: Number(event.target.value) })
    },
    [value, onChange],
  )
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="Sampled colours" className="flex flex-col gap-2">
        {value.colours.map((colour, index) => (
          <ColourRow
            // biome-ignore lint/suspicious/noArrayIndexKey: a sample is known only by its place in the list
            key={index}
            index={index}
            colour={colour}
            removable={value.colours.length > 1}
            onColour={handleColour}
            onRemove={handleRemove}
          />
        ))}
      </ul>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={value.colours.length >= MAX_RANGE_COLOURS}
        onClick={handleAdd}
      >
        <RiAddLine aria-hidden="true" className="size-4" />
        Add a colour
      </Button>
      <div className="flex flex-col gap-1">
        <Label htmlFor={fuzzinessId}>Fuzziness</Label>
        <Input
          id={fuzzinessId}
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_FUZZINESS}
          step={1}
          value={value.fuzziness}
          onChange={handleFuzziness}
        />
      </div>
    </div>
  )
}
