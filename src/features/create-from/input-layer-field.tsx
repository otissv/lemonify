import { useCallback } from 'react'

import { RadioField, RadioOption } from '@/features/create-from/radio-field'
import {
  InputLayerChoiceSchema,
  NEW_INPUT_LAYER,
} from '@/features/workflows/create-from'
import type { InputLayerChoice } from '@/features/workflows/create-from'

interface InputLayerFieldProps {
  /** The pixel layers that can become the input layer, by the name each is shown by. */
  candidates: ReadonlyArray<{ id: string; name: string }>
  value: InputLayerChoice
  disabled: boolean
  onChange: (choice: InputLayerChoice) => void
}

/** Which pixel layer of the document becomes the new workflow's input layer, or a new empty one. */
export function InputLayerField({
  candidates,
  value,
  disabled,
  onChange,
}: InputLayerFieldProps): React.JSX.Element {
  const handleSelect = useCallback(
    (selected: string): void => {
      const parsed = InputLayerChoiceSchema.safeParse(selected)
      if (parsed.success) onChange(parsed.data)
    },
    [onChange],
  )

  return (
    <RadioField legend="Input layer" disabled={disabled}>
      {candidates.map((candidate) => (
        <RadioOption
          key={candidate.id}
          value={candidate.id}
          label={candidate.name}
          hint="Each input image goes in this layer; its image becomes the first input."
          checked={value === candidate.id}
          onSelect={handleSelect}
        />
      ))}
      <RadioOption
        value={NEW_INPUT_LAYER}
        label="A new empty input layer"
        hint="Each input image goes in a new layer, drawn first, under every other step."
        checked={value === NEW_INPUT_LAYER}
        onSelect={handleSelect}
      />
    </RadioField>
  )
}
