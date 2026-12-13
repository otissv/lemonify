import { useId } from 'react'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { NamedModelSummary } from '@/features/ai/ai-tools'

interface ModelSelectFieldProps {
  models: ReadonlyArray<NamedModelSummary>
  value: string
  onChange: (model: string) => void
}

/** The Model field of an AI step's settings: the models its catalogue offers, and a warning when the step names one the server does not have. */
export function ModelSelectField({
  models,
  value,
  onChange,
}: ModelSelectFieldProps): React.JSX.Element {
  const modelId = useId()
  const known = models.some(({ name }) => name === value)

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={modelId}>Model</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={modelId} aria-label="Model">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {models.map((model) => (
            <SelectItem key={model.name} value={model.name}>
              {model.description}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!known && (
        <p role="alert" className="text-caption text-destructive">
          The model "{value}" is not available on the server.
        </p>
      )}
    </div>
  )
}
