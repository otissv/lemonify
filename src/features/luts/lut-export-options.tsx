import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DEFAULT_LUT_GRID,
  LUT_GRIDS,
  LutFormat,
  LutFormatSchema,
  LutGridSchema,
} from '@/features/luts/lut-export'
import type { LeftOutStep } from '@/features/luts/lut-export'
import { lutFileUrl } from '@/features/luts/lut-url'
import { exportLutOptions } from '@/features/luts/luts-queries'
import { settlePipeline } from '@/features/pipeline/pipeline-sync'
import { errorMessage } from '@/lib/error-message'

const EXPORT_FAILED = 'The LUT could not be exported.'
const FORMAT_LABELS: Readonly<Record<LutFormat, string>> = {
  [LutFormat.Cube]: '.cube',
  [LutFormat.Hald]: 'Hald PNG',
}

function download(href: string): void {
  const link = document.createElement('a')
  link.href = href
  link.rel = 'noopener'
  link.click()
}

function LeftOutList({
  steps,
}: {
  steps: ReadonlyArray<LeftOutStep>
}): React.JSX.Element | null {
  if (steps.length === 0) return null
  return (
    <div className="text-caption text-muted-foreground">
      <p>Left out of the LUT:</p>
      <ul className="list-disc pl-4">
        {steps.map((step) => (
          <li key={step.stepId}>
            {step.name}: {step.reason}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Exports the document's colour steps as a LUT, which downloads and is kept in the library (LUT decisions 1 to 4). */
export function LutExportOptions({
  documentId,
}: {
  documentId: string
}): React.JSX.Element {
  const ids = { heading: useId(), grid: useId(), format: useId() }
  const [grid, setGrid] = useState<(typeof LUT_GRIDS)[number]>(DEFAULT_LUT_GRID)
  const [format, setFormat] = useState<LutFormat>(LutFormat.Cube)
  const made = useMutation(
    exportLutOptions(useQueryClient(), documentId, settlePipeline),
  )

  function handleGridChange(value: string): void {
    const chosen = LutGridSchema.safeParse(Number(value))
    if (chosen.success) setGrid(chosen.data)
  }

  function handleFormatChange(value: string): void {
    const chosen = LutFormatSchema.safeParse(value)
    if (chosen.success) setFormat(chosen.data)
  }

  /** The file downloads even when the person has gone elsewhere by then. */
  async function handleExport(): Promise<void> {
    try {
      const { lut } = await made.mutateAsync({ grid, format })
      download(lutFileUrl(lut.id, format))
    } catch {
      // Said below, from `made.error`.
    }
  }

  return (
    <section
      aria-labelledby={ids.heading}
      className="flex flex-col gap-4 border-t border-border p-4"
    >
      <h3 id={ids.heading} className="text-body-md font-medium">
        LUT of the colour steps
      </h3>
      <div className="flex flex-col gap-2">
        <Label id={ids.grid}>Grid</Label>
        <Select value={String(grid)} onValueChange={handleGridChange}>
          <SelectTrigger aria-labelledby={ids.grid} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LUT_GRIDS.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {size}³
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Label id={ids.format}>LUT format</Label>
        <Select value={format} onValueChange={handleFormatChange}>
          <SelectTrigger aria-labelledby={ids.format} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.values(LutFormat).map((value) => (
              <SelectItem key={value} value={value}>
                {FORMAT_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {format === LutFormat.Hald && (
        <p className="text-caption text-muted-foreground">
          A Hald PNG holds only square grids, so the nearest one is used.
        </p>
      )}
      <Button
        size="sm"
        disabled={made.isPending}
        onClick={() => void handleExport()}
      >
        {made.isPending ? 'Exporting…' : 'Export LUT'}
      </Button>
      <p
        role="status"
        className="text-caption wrap-break-word text-muted-foreground"
      >
        {made.data
          ? `Saved to your library as ${made.data.lut.name} and downloading.`
          : ''}
      </p>
      {made.data && <LeftOutList steps={made.data.leftOut} />}
      {made.error !== null && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(made.error, EXPORT_FAILED)}
        </p>
      )}
    </section>
  )
}
