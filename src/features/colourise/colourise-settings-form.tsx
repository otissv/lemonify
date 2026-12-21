import { COLOURISE_STRENGTH } from '@/features/ai/ai-tools'
import type {
  ColouriseCatalogue,
  ColouriseSettings,
} from '@/features/ai/ai-tools'
import { ModelSelectField } from '@/features/ai/model-select-field'
import { StrengthField } from '@/features/ai/strength-field'

interface ColouriseSettingsFormProps {
  catalogue: ColouriseCatalogue
  settings: ColouriseSettings
  onChange: (settings: ColouriseSettings) => void
}

/** Colourise's settings (AI tools decisions 60 and 64): the model, and Strength, saved once a slider move is let go or a typed value is committed. Strength is drawn over the kept result, so changing it runs nothing again. */
export function ColouriseSettingsForm({
  catalogue,
  settings,
  onChange,
}: ColouriseSettingsFormProps): React.JSX.Element {
  function handleModelChange(model: string): void {
    onChange({ ...settings, model })
  }

  function handleStrengthCommit(strength: number): void {
    onChange({ ...settings, strength })
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <ModelSelectField
        models={catalogue.models}
        value={settings.model}
        onChange={handleModelChange}
      />
      <StrengthField
        value={settings.strength}
        min={COLOURISE_STRENGTH.min}
        max={COLOURISE_STRENGTH.max}
        onCommit={handleStrengthCommit}
      />
    </div>
  )
}
