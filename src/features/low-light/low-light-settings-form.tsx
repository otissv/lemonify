import { LOW_LIGHT_STRENGTH } from '@/features/ai/ai-tools'
import type {
  LowLightCatalogue,
  LowLightSettings,
} from '@/features/ai/ai-tools'
import { ModelSelectField } from '@/features/ai/model-select-field'
import { StrengthField } from '@/features/ai/strength-field'

interface LowLightSettingsFormProps {
  catalogue: LowLightCatalogue
  settings: LowLightSettings
  onChange: (settings: LowLightSettings) => void
}

/** Low-light enhance's settings (AI tools decisions 72, 75 and 76): the model, and Strength, saved once a slider move is let go or a typed value is committed. Strength is drawn over the kept result, so changing it runs nothing again. */
export function LowLightSettingsForm({
  catalogue,
  settings,
  onChange,
}: LowLightSettingsFormProps): React.JSX.Element {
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
        min={LOW_LIGHT_STRENGTH.min}
        max={LOW_LIGHT_STRENGTH.max}
        onCommit={handleStrengthCommit}
      />
    </div>
  )
}
