import { useCallback, useState } from 'react'

import { LIBRARY_WAYS, MaskAddWay } from '@/features/masks/mask-add-ways'
import { MaskImageAdder } from '@/features/masks/mask-image-adder'
import { MaskAddForm, MaskPartAdder } from '@/features/masks/mask-part-adder'
import { MaskRefiner } from '@/features/masks/mask-refiner'

/** The settings of a way that reads only the mask and the library: Image or Select and Mask. Nothing for any other way. */
export function LibraryMaskForm({
  way,
  onClose,
}: {
  way: MaskAddWay
  onClose: () => void
}): React.JSX.Element | null {
  if (way === MaskAddWay.Image)
    return (
      <MaskAddForm way={way} onClose={onClose}>
        <MaskImageAdder onAdded={onClose} />
      </MaskAddForm>
    )
  if (way === MaskAddWay.SelectAndMask)
    return (
      <MaskAddForm way={way} onClose={onClose}>
        <MaskRefiner onAdded={onClose} />
      </MaskAddForm>
    )
  return null
}

/** Add to mask where there is no document picture to read, as in a workflow: Image and Select and Mask. */
export function LibraryMaskAdder(): React.JSX.Element {
  const [open, setOpen] = useState<MaskAddWay>()
  const handleClose = useCallback((): void => {
    setOpen(undefined)
  }, [])
  return (
    <MaskPartAdder ways={LIBRARY_WAYS} open={open} onOpenChange={setOpen}>
      {open !== undefined && (
        <LibraryMaskForm way={open} onClose={handleClose} />
      )}
    </MaskPartAdder>
  )
}
