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
import { exportLut } from '@/features/luts/lut-functions'
import { lutFileUrl } from '@/features/luts/lut-url'
import { settlePipeline } from '@/features/pipeline/pipeline-sync'
import { errorMessage } from '@/lib/error-message'

const EXPORT_FAILED = 'The LUT could not be exported.'
const FORMAT_LABELS: Readonly<Record<LutFormat, string>> = {
  [LutFormat.Cube]: '.cube',
  [LutFormat.Hald]: 'Hald PNG',
}

type ExportState =
  | { kind: 'idle' }
  | { kind: 'exporting' }
  | { kind: 'done'; name: string; leftOut: ReadonlyArray<LeftOutStep> }
  | { kind: 'failed'; error: string }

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
  const [state, setState] = useState<ExportState>({ kind: 'idle' })

  function handleGridChange(value: string): void {
    const chosen = LutGridSchema.safeParse(Number(value))
    if (chosen.success) setGrid(chosen.data)
  }

  function handleFormatChange(value: string): void {
    const chosen = LutFormatSchema.safeParse(value)
    if (chosen.success) setFormat(chosen.data)
  }

  async function handleExport(): Promise<void> {
    setState({ kind: 'exporting' })
    try {
      await settlePipeline(documentId)
      const { lut, leftOut } = await exportLut({
        data: { documentId, grid, format },
      })
      download(lutFileUrl(lut.id, format))
      setState({ kind: 'done', name: lut.name, leftOut })
    } catch (caught) {
      setState({ kind: 'failed', error: errorMessage(caught, EXPORT_FAILED) })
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
        disabled={state.kind === 'exporting'}
        onClick={() => void handleExport()}
      >
        {state.kind === 'exporting' ? 'Exporting…' : 'Export LUT'}
      </Button>
      <p
        role="status"
        className="text-caption wrap-break-word text-muted-foreground"
      >
        {state.kind === 'done'
          ? `Saved to your library as ${state.name} and downloading.`
          : ''}
      </p>
      {state.kind === 'done' && <LeftOutList steps={state.leftOut} />}
      {state.kind === 'failed' && (
        <p role="alert" className="text-caption text-destructive">
          {state.error}
        </p>
      )}
    </section>
  )
}
