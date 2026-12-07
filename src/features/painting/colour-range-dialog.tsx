import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DEFAULT_FUZZINESS } from '@/features/masks/colour-range'
import type { ColourRange } from '@/features/masks/colour-range'
import {
  ColourRangeFields,
  NEW_COLOUR,
} from '@/features/masks/colour-range-fields'
import { colourRangeShape } from '@/features/masks/colour-range-functions'
import { SHAPE_JOIN_CHOICES } from '@/features/masks/colour-range-join'
import { MaskChoice } from '@/features/masks/mask-fields'
import { editSelection } from '@/features/painting/painting-actions'
import type { SelectionShapeMode } from '@/features/painting/selection'
import { FULL_STRENGTH } from '@/features/painting/selection-modes'
import { errorMessage } from '@/lib/error-message'
import { useUiStore } from '@/store/ui-store'

const FAILED = 'Color Range could not be worked out.'
const START: ColourRange = {
  colours: [NEW_COLOUR],
  fuzziness: DEFAULT_FUZZINESS,
}

/** The canvas stays usable while Color Range is open, so its colours can be sampled from the picture with the eyedropper, as in Photoshop; × and Escape close it. */
function keepOpen(event: Event): void {
  event.preventDefault()
}

/** Color Range on a pixel layer's selection (masks decision 13), from the Select menu: the core works out the shape from the layer's own pixels, as `document select --colour-range` does, and it joins the selection as the mode says. */
export function ColourRangeDialog(): React.JSX.Element | null {
  const request = useUiStore((state) => state.colourRange)
  const setRequest = useUiStore((state) => state.setColourRange)
  const [range, setRange] = useState<ColourRange>(START)
  const [mode, setMode] = useState<SelectionShapeMode>('new')
  const [problem, setProblem] = useState('')
  const [working, setWorking] = useState(false)

  const handleOpenChange = useCallback(
    (open: boolean): void => {
      if (open) return
      setRequest(undefined)
      setProblem('')
    },
    [setRequest],
  )

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
      event.preventDefault()
      if (request === undefined) return
      setWorking(true)
      try {
        const shape = await colourRangeShape({
          data: {
            documentId: request.documentId,
            layerId: request.stepId,
            range,
          },
        })
        const refused = editSelection(request.documentId, request.stepId, {
          shape: { mode, shape, strength: FULL_STRENGTH },
        })
        setProblem(refused)
        if (refused === '') setRequest(undefined)
      } catch (error) {
        setProblem(errorMessage(error, FAILED))
      } finally {
        setWorking(false)
      }
    },
    [request, range, mode, setRequest],
  )

  const handleSubmitEvent = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      void handleSubmit(event)
    },
    [handleSubmit],
  )

  if (request === undefined) return null
  return (
    <Dialog open modal={false} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-sm" onInteractOutside={keepOpen}>
        <DialogHeader>
          <DialogTitle>Color Range</DialogTitle>
          <DialogDescription>
            Selects every pixel of the layer by how near it is to the colours
            sampled: fully at them, less further away, and not at all past the
            fuzziness.
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={handleSubmitEvent}>
          <ColourRangeFields value={range} onChange={setRange} />
          <MaskChoice
            label="Joins the selection"
            value={mode}
            choices={SHAPE_JOIN_CHOICES}
            onChoose={setMode}
          />
          {problem === '' ? null : (
            <p role="alert" className="text-caption text-destructive">
              {problem}
            </p>
          )}
          <Button type="submit" disabled={working}>
            Select by colour
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
