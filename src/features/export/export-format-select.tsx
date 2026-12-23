import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { exportFormatsQuery } from '@/features/export/export-formats-query'
import {
  EXPORT_FORMAT_LABELS,
  ExportFormat,
} from '@/features/export/export-settings'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The formats could not be read.'

interface ExportFormatSelectProps {
  value: ExportFormat
  onChange: (format: ExportFormat) => void
}

function isExportFormat(value: string): value is ExportFormat {
  return Object.values<string>(ExportFormat).includes(value)
}

/** The formats this server can write, read when the picker is first shown. */
export function ExportFormatSelect({
  value,
  onChange,
}: ExportFormatSelectProps): React.JSX.Element {
  const { data: formats, error } = useQuery(exportFormatsQuery)
  const labelId = useId()

  function handleChange(next: string): void {
    if (isExportFormat(next) && next !== value) onChange(next)
  }

  return (
    <div className="flex flex-col gap-2">
      <Label id={labelId}>Format</Label>
      <Select
        value={value}
        onValueChange={handleChange}
        disabled={formats === undefined}
      >
        <SelectTrigger aria-labelledby={labelId} className="w-full">
          <SelectValue>{EXPORT_FORMAT_LABELS[value]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {formats?.map((format) => (
            <SelectItem key={format} value={format}>
              {EXPORT_FORMAT_LABELS[format]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
    </div>
  )
}
