import type { DenoiseCatalogue, DenoiseSettings } from '@/features/ai/ai-tools'
import { ModelSelectField } from '@/features/ai/model-select-field'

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
  function handleModelChange(model: string): void {
    onChange({ model })
  }

  return (
    <div className="flex flex-col gap-2 p-4">
      <ModelSelectField
        models={catalogue.models}
        value={settings.model}
        onChange={handleModelChange}
      />
    </div>
  )
}
