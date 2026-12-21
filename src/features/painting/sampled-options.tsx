import { useId } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { useSelectedStep } from '@/features/layer-tools/use-selected-step'
import type { SampledSettings } from '@/features/painting/brush-settings'
import type { SampledTool } from '@/features/painting/sampled-strokes'
import {
  ClearPainting,
  StrokeShapeSettings,
  ToolHint,
} from '@/features/painting/stroke-tool-options'
import { useUiStore } from '@/store/ui-store'

type ChangeSampled = (changes: Partial<SampledSettings>) => void

interface SourcePickerProps {
  documentId: string
  tool: SampledTool
}

/** "Set source", for keyboard, touch and pen (decision 29): the next press on the canvas sets the source. Says whether the selected layer has one. */
function SourcePicker({
  documentId,
  tool,
}: SourcePickerProps): React.JSX.Element {
  const step = useSelectedStep(documentId)
  const source = useUiStore((state) => state.sources[tool])
  const picking = useUiStore((state) => state.pickingSource === tool)
  const pickSourceFor = useUiStore((state) => state.pickSourceFor)
  const status = useId()
  const hasSource = source !== undefined && source.stepId === step?.id

  function handleClick(): void {
    pickSourceFor(picking ? undefined : tool)
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="outline"
        aria-pressed={picking}
        aria-describedby={status}
        onClick={handleClick}
      >
        {picking ? 'Press the canvas to set the source' : 'Set source'}
      </Button>
      <p
        id={status}
        role="status"
        className="text-caption text-muted-foreground"
      >
        {hasSource
          ? 'Source set. Alt-click to move it.'
          : 'No source yet: Alt-click the layer, or press Set source.'}
      </p>
    </div>
  )
}

interface SettingSwitchProps {
  label: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}

function SettingSwitch({
  label,
  checked,
  onCheckedChange,
}: SettingSwitchProps): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  )
}

interface SampledOptionsProps extends LayerToolOptionsProps {
  tool: SampledTool
  settings: SampledSettings
  onChange: ChangeSampled
  children: React.ReactNode
}

/** A tool that copies from a source, in the Tool options tab: what it does (its children), its source, aligned, what it samples, its brush, and clearing the layer's painting. */
function SampledOptions({
  documentId,
  tool,
  settings,
  onChange,
  children,
}: SampledOptionsProps): React.JSX.Element {
  function handleAligned(aligned: boolean): void {
    onChange({ aligned })
  }

  function handleLive(live: boolean): void {
    onChange({ sampling: live ? 'live' : 'before' })
  }

  return (
    <div className="flex flex-col gap-4">
      <ToolHint>{children}</ToolHint>
      <SourcePicker documentId={documentId} tool={tool} />
      <SettingSwitch
        label="Aligned: keep the source's distance between strokes"
        checked={settings.aligned}
        onCheckedChange={handleAligned}
      />
      <SettingSwitch
        label="Copy what this stroke paints"
        checked={settings.sampling === 'live'}
        onCheckedChange={handleLive}
      />
      <StrokeShapeSettings settings={settings} onChange={onChange} />
      <ClearPainting documentId={documentId} />
    </div>
  )
}

/** The clone's settings in the Tool options tab. */
export function CloneOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  const clone = useUiStore((state) => state.clone)
  const setClone = useUiStore((state) => state.setClone)
  return (
    <SampledOptions
      documentId={documentId}
      tool="clone"
      settings={clone}
      onChange={setClone}
    >
      Copies the layer's own pixels from the source under the brush.
    </SampledOptions>
  )
}

/** The heal's settings in the Tool options tab. */
export function HealOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  const heal = useUiStore((state) => state.heal)
  const setHeal = useUiStore((state) => state.setHeal)
  return (
    <SampledOptions
      documentId={documentId}
      tool="heal"
      settings={heal}
      onChange={setHeal}
    >
      Copies from the source and blends it into the pixels around the stroke,
      with no seam.
    </SampledOptions>
  )
}
