import { FACE_RESTORE_STRENGTH } from '@/features/ai/ai-tools'
import type {
  FaceRestoreCatalogue,
  FaceRestoreSettings,
} from '@/features/ai/ai-tools'
import { ModelSelectField } from '@/features/ai/model-select-field'
import { StrengthField } from '@/features/ai/strength-field'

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
        min={FACE_RESTORE_STRENGTH.min}
        max={FACE_RESTORE_STRENGTH.max}
        onCommit={handleStrengthCommit}
      />
    </div>
  )
}
