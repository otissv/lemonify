import { useCallback } from 'react'

import { RadioField, RadioOption } from '@/features/create-from/radio-field'
import {
  ImageChoice,
  ImageChoiceSchema,
} from '@/features/workflows/create-from'

const CHOICES: ReadonlyArray<{
  value: ImageChoice
  label: string
  hint: string
}> = [
  {
    value: ImageChoice.Keep,
    label: 'Keep the other images',
    hint: 'Every other pixel layer keeps its image, the same in every run.',
  },
  {
    value: ImageChoice.Remove,
    label: 'Remove the other images',
    hint: 'Every other image becomes an input image too, and its layer is empty.',
  },
]

interface ImageChoiceFieldProps {
  value: ImageChoice
  disabled: boolean
  onChange: (choice: ImageChoice) => void
}

/** What a new workflow does with the images of the document's other pixel layers. */
export function ImageChoiceField({
  value,
  disabled,
  onChange,
}: ImageChoiceFieldProps): React.JSX.Element {
  const handleSelect = useCallback(
    (selected: string): void => {
      const parsed = ImageChoiceSchema.safeParse(selected)
      if (parsed.success) onChange(parsed.data)
    },
    [onChange],
  )

  return (
    <RadioField legend="Other images" disabled={disabled}>
      {CHOICES.map((choice) => (
        <RadioOption
          key={choice.value}
          value={choice.value}
          label={choice.label}
          hint={choice.hint}
          checked={value === choice.value}
          onSelect={handleSelect}
        />
      ))}
    </RadioField>
  )
}
