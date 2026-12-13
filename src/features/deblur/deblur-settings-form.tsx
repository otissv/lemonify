import { useId } from 'react'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DEBLUR_BLUR_LABELS,
  DEBLUR_STRENGTH,
  DeblurBlur,
} from '@/features/ai/ai-tools'
import type { DeblurCatalogue, DeblurSettings } from '@/features/ai/ai-tools'
import { StrengthField } from '@/features/ai/strength-field'

interface DeblurSettingsFormProps {
  catalogue: DeblurCatalogue
  settings: DeblurSettings
  onChange: (settings: DeblurSettings) => void
}

const BLURS: ReadonlyArray<DeblurBlur> = Object.values(DeblurBlur)

function isBlur(value: string): value is DeblurBlur {
  return BLURS.some((blur) => blur === value)
}

/** Deblur's settings (AI tools decisions 66 and 70): the kind of blur, which chooses the model and runs the step again, and Strength, saved once a slider move is let go or a typed value is committed. Strength is drawn over the kept result, so changing it runs nothing again. */
export function DeblurSettingsForm({
  catalogue,
  settings,
  onChange,
}: DeblurSettingsFormProps): React.JSX.Element {
  const blurId = useId()
  const offered = BLURS.filter((blur) =>
    catalogue.models.some((model) => model.blur === blur),
  )
  const known = offered.includes(settings.blur)

  function handleBlurChange(value: string): void {
    if (isBlur(value)) onChange({ ...settings, blur: value })
  }

  function handleStrengthCommit(strength: number): void {
    onChange({ ...settings, strength })
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={blurId}>Blur</Label>
        <Select value={settings.blur} onValueChange={handleBlurChange}>
          <SelectTrigger id={blurId} aria-label="Blur">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {offered.map((blur) => (
              <SelectItem key={blur} value={blur}>
                {DEBLUR_BLUR_LABELS[blur]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!known && (
          <p role="alert" className="text-caption text-destructive">
            The server has no model for {settings.blur} blur.
          </p>
        )}
      </div>
      <StrengthField
        value={settings.strength}
        min={DEBLUR_STRENGTH.min}
        max={DEBLUR_STRENGTH.max}
        onCommit={handleStrengthCommit}
      />
    </div>
  )
}
