import { useEffect, useId, useState } from 'react'

import { Label } from '@/components/ui/label'
import {
  NumberSlider,
  NumberSliderHeader,
  NumberSliderInput,
  NumberSliderLabel,
  NumberSliderTrack,
} from '@/components/ui/number-slider'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FACE_RESTORE_STRENGTH } from '@/features/ai/ai-tools'
import type {
  FaceRestoreCatalogue,
  FaceRestoreSettings,
} from '@/features/ai/ai-tools'

interface FaceRestoreSettingsFormProps {
  catalogue: FaceRestoreCatalogue
  settings: FaceRestoreSettings
  onChange: (settings: FaceRestoreSettings) => void
}

/** Face restoration's settings (AI tools decisions 41 and 45): the model, and Strength, saved once a slider move is let go or a typed value is committed, so a drag is one change and one run. */
export function FaceRestoreSettingsForm({
  catalogue,
  settings,
  onChange,
}: FaceRestoreSettingsFormProps): React.JSX.Element {
  const modelId = useId()
  const known = catalogue.models.some(({ name }) => name === settings.model)
  const [strength, setStrength] = useState(settings.strength)

  useEffect(() => {
    setStrength(settings.strength)
  }, [settings.strength])

  function handleModelChange(model: string): void {
    onChange({ ...settings, model })
  }

  function handleStrengthCommit(next: number): void {
    onChange({ ...settings, strength: next })
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={modelId}>Model</Label>
        <Select value={settings.model} onValueChange={handleModelChange}>
          <SelectTrigger id={modelId} aria-label="Model">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {catalogue.models.map((model) => (
              <SelectItem key={model.name} value={model.name}>
                {model.description}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!known && (
          <p role="alert" className="text-caption text-destructive">
            The model "{settings.model}" is not available on the server.
          </p>
        )}
      </div>
      <NumberSlider
        label="Strength"
        value={strength}
        min={FACE_RESTORE_STRENGTH.min}
        max={FACE_RESTORE_STRENGTH.max}
        onValueChange={setStrength}
        onValueCommit={handleStrengthCommit}
      >
        <NumberSliderHeader>
          <NumberSliderLabel />
          <NumberSliderInput unit="%" />
        </NumberSliderHeader>
        <NumberSliderTrack />
      </NumberSlider>
    </div>
  )
}
