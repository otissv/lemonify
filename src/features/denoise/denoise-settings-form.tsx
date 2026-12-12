import { useId } from 'react'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { DenoiseCatalogue, DenoiseSettings } from '@/features/ai/ai-tools'

interface DenoiseSettingsFormProps {
  catalogue: DenoiseCatalogue
  settings: DenoiseSettings
  onChange: (settings: DenoiseSettings) => void
}

/** Denoise's settings (AI tools decision 39): only the model; the step's mask and density soften the result. */
export function DenoiseSettingsForm({
  catalogue,
  settings,
  onChange,
}: DenoiseSettingsFormProps): React.JSX.Element {
  const modelId = useId()
  const known = catalogue.models.some(({ name }) => name === settings.model)

  function handleModelChange(model: string): void {
    onChange({ model })
  }

  return (
    <div className="flex flex-col gap-2 p-4">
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
  )
}
