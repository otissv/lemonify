import { useCallback, useState } from 'react'

import { maskIssue, withAddedMaskStep } from '@/features/masks/mask'
import { useMaskEditing } from '@/features/masks/mask-editing'
import { imagePart } from '@/features/masks/mask-part-geometry'
import { ImagePicker } from '@/features/workflows/fields/image-picker'

/** Adds a library image to the mask's list, by its brightness and placed as a layer is (masks decision 12), as one change; refused past the images a mask may use. */
export function MaskImageAdder({
  onAdded,
}: {
  onAdded: () => void
}): React.JSX.Element {
  const { mask, onChange } = useMaskEditing('MaskImageAdder')
  const [problem, setProblem] = useState<string>()
  const handlePick = useCallback(
    (sourceId: string): void => {
      const next = withAddedMaskStep(mask, imagePart(sourceId))
      const refused = maskIssue(next)
      setProblem(refused)
      if (refused !== undefined) return
      onChange(next)
      onAdded()
    },
    [mask, onChange, onAdded],
  )
  return (
    <div className="flex flex-col gap-2">
      <ImagePicker
        label="Mask image"
        uploadLabel="Upload a mask image…"
        onPick={handlePick}
      />
      {problem !== undefined && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}
