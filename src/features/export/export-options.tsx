import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ExportFieldControl } from '@/features/export/export-field'
import {
  DEFAULT_EXPORT_SETTINGS,
  defaultExportSettings,
  visibleExportFields,
} from '@/features/export/export-settings'
import type {
  ExportFormat,
  ExportOptionValue,
  ExportSettings,
} from '@/features/export/export-settings'
import { ExportFormatSelect } from '@/features/export/export-format-select'
import { Input } from '@/components/ui/input'
import { followJob } from '@/features/jobs/follow-job'
import { requestExport } from '@/features/render/renders-client'
import { resultDownloadUrl } from '@/features/documents/image-urls'
import { errorMessage } from '@/lib/error-message'
import { JobKind, JobState } from '@/server/jobs/job-types'
import { usePreview } from '@/features/pipeline/use-preview'
import { useUiStore } from '@/store/ui-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { PERCENT } from '@/lib/numbers'

interface ExportOptionsProps {
  documentId: string
}

interface ExportFieldsProps {
  settings: ExportSettings
  onChange: (settings: ExportSettings) => void
}

const BLOCKED_BY_RENDER =
  'Run the AI steps and set up every step before exporting.'
const EXPORT_FAILED = 'The image could not be exported.'

function ExportFields({
  settings,
  onChange,
}: ExportFieldsProps): React.JSX.Element {
  const metadataId = useId()
  const fields = visibleExportFields(settings.format, settings.options)

  function handleFormatChange(format: ExportFormat): void {
    onChange({
      ...settings,
      ...defaultExportSettings(format),
      keepMetadata: settings.keepMetadata,
    })
  }

  function handleOptionChange(name: string, value: ExportOptionValue): void {
    onChange({ ...settings, options: { ...settings.options, [name]: value } })
  }

  function handleMetadataChange(keepMetadata: boolean): void {
    onChange({ ...settings, keepMetadata })
  }

  return (
    <>
      <ExportFormatSelect
        value={settings.format}
        onChange={handleFormatChange}
      />

      {fields.map((field) => (
        <ExportFieldControl
          key={`${settings.format}-${field.name}`}
          field={field}
          value={settings.options[field.name]}
          onChange={handleOptionChange}
        />
      ))}

      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={metadataId}>Keep metadata</Label>
        <Switch
          id={metadataId}
          checked={settings.keepMetadata}
          onCheckedChange={handleMetadataChange}
        />
      </div>
    </>
  )
}

function startDownload(resultId: string): void {
  const link = document.createElement('a')
  link.href = resultDownloadUrl(resultId)
  link.rel = 'noopener'
  link.click()
}

/** Exports the image as shown, at full size: the server makes it as a job, and the finished file downloads in the browser. */
export function ExportOptions({
  documentId,
}: ExportOptionsProps): React.JSX.Element {
  const stored = useUiStore((state) => state.exportSettings[documentId])
  const setExportSettings = useUiStore((state) => state.setExportSettings)
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  const preview = usePreview(documentId)
  const blocked =
    (preview?.pending.length ?? 0) > 0 ||
    (preview?.problems.length ?? 0) > 0 ||
    (session?.pending.length ?? 0) > 0
  const widthId = useId()
  const [width, setWidth] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [exported, setExported] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const settings = stored ?? DEFAULT_EXPORT_SETTINGS
  const exporting = progress !== null

  const handleChange = useCallback(
    (next: ExportSettings): void => {
      setExportSettings(documentId, next)
    },
    [documentId, setExportSettings],
  )

  function handleWidthChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setWidth(event.target.value)
  }

  async function handleExport(): Promise<void> {
    if (!preview || blocked) return
    const chosenWidth = width.trim() === '' ? undefined : Number(width)
    if (
      chosenWidth !== undefined &&
      !(Number.isInteger(chosenWidth) && chosenWidth > 0)
    ) {
      setError('Enter the width as a whole number of pixels.')
      return
    }
    setProgress(0)
    setExported(null)
    setError(null)
    try {
      const queued = await requestExport({
        documentId,
        settings,
        width: chosenWidth,
      })
      const ended = await followJob(
        queued.id,
        new AbortController().signal,
        (job) => {
          setProgress(job.progress)
        },
      )
      if (
        ended?.state === JobState.Done &&
        ended.result?.kind === JobKind.Export
      ) {
        startDownload(ended.result.resultId)
        setExported(
          'The export is ready and downloading. It is also kept in Results.',
        )
        return
      }
      setError(ended?.error ?? EXPORT_FAILED)
    } catch (caught) {
      setError(errorMessage(caught, EXPORT_FAILED))
    } finally {
      setProgress(null)
    }
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <ExportFields settings={settings} onChange={handleChange} />
      <div className="flex flex-col gap-2">
        <Label htmlFor={widthId}>Width (pixels)</Label>
        <Input
          id={widthId}
          type="number"
          inputMode="numeric"
          min={1}
          placeholder="Keep the size"
          value={width}
          onChange={handleWidthChange}
        />
      </div>
      <Button
        size="sm"
        disabled={exporting || !preview || blocked}
        onClick={() => void handleExport()}
      >
        {exporting
          ? `Exporting ${Math.round((progress ?? 0) * PERCENT)}%`
          : 'Export'}
      </Button>
      <p role="status" className="text-caption break-all text-muted-foreground">
        {exported ?? ''}
        {blocked ? BLOCKED_BY_RENDER : ''}
      </p>
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
