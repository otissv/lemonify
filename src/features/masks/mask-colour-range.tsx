import { useCallback, useState } from 'react'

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
  /** Called once the part is added, so the settings can close. */
  onAdded: () => void
}

/** Color Range in a document's mask options (masks decision 13): the core makes the part from a pixel layer's colours, as `document step mask-colour-range` does, and it is added to the end of the mask's list as one change. */
export function MaskColourRange({
  documentId,
  stepId,
  layers,
  mask,
  onChange,
  onAdded,
}: MaskColourRangeProps): React.JSX.Element | null {
  const [range, setRange] = useState<ColourRange>(START)
  const [mode, setMode] = useState<SelectionMode>('add')
  const [fromId, setFromId] = useState(layers[0]?.id ?? '')
  const [problem, setProblem] = useState('')
  const [working, setWorking] = useState(false)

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
      onAdded()
    } catch (error) {
      setProblem(errorMessage(error, FAILED))
    } finally {
      setWorking(false)
    }
  }, [documentId, stepId, fromId, range, mode, mask, onChange, onAdded])

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      event.preventDefault()
      void handleApply()
    },
    [handleApply],
  )

  if (layers.length === 0) return null
  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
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
      <Button type="submit" size="sm" disabled={working}>
        Add by colour
      </Button>
    </form>
  )
}
