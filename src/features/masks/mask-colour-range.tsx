import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { DEFAULT_FUZZINESS } from '@/features/masks/colour-range'
import type { ColourRange } from '@/features/masks/colour-range'
import {
  ColourRangeFields,
  NEW_COLOUR,
} from '@/features/masks/colour-range-fields'
import { colourRangeMaskPart } from '@/features/masks/colour-range-functions'
import { JOIN_CHOICES } from '@/features/masks/colour-range-join'
import { maskIssue, withAddedMaskStep } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { LayerPicker } from '@/features/masks/layer-picker'
import { MaskChoice } from '@/features/masks/mask-fields'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { FULL_STRENGTH } from '@/features/painting/selection-modes'
import { errorMessage } from '@/lib/error-message'

const FAILED = 'Color Range could not be worked out.'
const START: ColourRange = {
  colours: [NEW_COLOUR],
  fuzziness: DEFAULT_FUZZINESS,
}

interface MaskColourRangeProps {
  documentId: string
  stepId: string
  /** The pixel layers the mask can take colours from: only the layer itself for a layer's own mask that follows it. */
  layers: ReadonlyArray<SelectionTarget>
  mask: Mask
  onChange: (mask: Mask) => void
}

/** Color Range in a document's mask options (masks decision 13): the core makes the part from a pixel layer's colours, as `document step mask-colour-range` does, and it is added to the end of the mask's list as one change. */
export function MaskColourRange({
  documentId,
  stepId,
  layers,
  mask,
  onChange,
}: MaskColourRangeProps): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  const [range, setRange] = useState<ColourRange>(START)
  const [mode, setMode] = useState<SelectionMode>('add')
  const [fromId, setFromId] = useState(layers[0]?.id ?? '')
  const [problem, setProblem] = useState('')
  const [working, setWorking] = useState(false)
  const formId = useId()

  const handleToggle = useCallback((): void => {
    setOpen((current) => !current)
  }, [])

  const handleApply = useCallback(async (): Promise<void> => {
    setWorking(true)
    try {
      const part = await colourRangeMaskPart({
        data: {
          documentId,
          stepId,
          fromId,
          range,
          join: { mode, strength: FULL_STRENGTH },
        },
      })
      const next = withAddedMaskStep(mask, part)
      const refused = maskIssue(next)
      setProblem(refused ?? '')
      if (refused !== undefined) return
      onChange(next)
      setOpen(false)
    } catch (error) {
      setProblem(errorMessage(error, FAILED))
    } finally {
      setWorking(false)
    }
  }, [documentId, stepId, fromId, range, mode, mask, onChange])

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      event.preventDefault()
      void handleApply()
    },
    [handleApply],
  )

  if (layers.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-controls={formId}
        onClick={handleToggle}
      >
        Color Range
      </Button>
      {open && (
        <form
          id={formId}
          className="flex flex-col gap-3"
          onSubmit={handleSubmit}
        >
          {layers.length > 1 && (
            <LayerPicker
              label="Colours from"
              layers={layers}
              value={fromId}
              onPick={setFromId}
            />
          )}
          <ColourRangeFields value={range} onChange={setRange} />
          <MaskChoice
            label="Joins the mask"
            value={mode}
            choices={JOIN_CHOICES}
            onChoose={setMode}
          />
          {problem === '' ? null : (
            <p role="alert" className="text-caption text-destructive">
              {problem}
            </p>
          )}
          <Button type="submit" disabled={working}>
            Add by colour
          </Button>
        </form>
      )}
    </div>
  )
}
