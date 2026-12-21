import { useMemo } from 'react'

import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import type {
  SampledSettings,
  StrokeSettings,
} from '@/features/painting/brush-settings'
import {
  chosenSource,
  crosshairAt,
  strokeOffset,
} from '@/features/painting/clone-source'
import type { Vector } from '@/features/painting/layer-space'
import { StrokeOverlay } from '@/features/painting/paint-overlay'
import type { StrokeSource } from '@/features/painting/paint-overlay'
import type { SampledTool } from '@/features/painting/sampled-strokes'
import { useUiStore } from '@/store/ui-store'

const NO_OFFSET: Vector = { x: 0, y: 0 }

const NOT_READY =
  'Set a source first: Alt-click the layer, or press Set source in the tool options.'

/** How the tool picks its source on this layer and starts each stroke from it (decisions 29 and 30). A source set on another layer is not this layer's, since a tool copies only its own layer. */
function useStrokeSource(
  tool: SampledTool,
  settings: SampledSettings,
  stepId: string,
): StrokeSource {
  const kept = useUiStore((state) => state.sources[tool])
  const picking = useUiStore((state) => state.pickingSource === tool)
  const setSource = useUiStore((state) => state.setSource)

  return useMemo((): StrokeSource => {
    const source = kept?.stepId === stepId ? kept : undefined
    return {
      picks: (event) => event.altKey || picking,
      pick: (at) => {
        setSource(tool, chosenSource(stepId, at))
      },
      startAt: (start) => {
        if (source === undefined) return undefined
        const started = strokeOffset(source, start, settings.aligned)
        if (started.source !== source) setSource(tool, started.source)
        return { tool, ...settings, offset: started.offset }
      },
      crosshairAt: (at, drawing) => {
        if (drawing?.tool === 'clone' || drawing?.tool === 'heal') {
          return { x: at.x + drawing.offset.x, y: at.y + drawing.offset.y }
        }
        return source === undefined
          ? undefined
          : crosshairAt(source, at, settings.aligned)
      },
      notReady: NOT_READY,
    }
  }, [kept, picking, setSource, settings, stepId, tool])
}

interface SampledOverlayProps extends Omit<LayerToolOverlayProps, 'target'> {
  tool: SampledTool
  settings: SampledSettings
  label: string
  description: string
}

/** A tool that copies from a source on the canvas: a stroke overlay with the source picked, shown and kept. */
function SampledOverlay({
  documentId,
  step,
  tool,
  settings,
  label,
  description,
}: SampledOverlayProps): React.JSX.Element | null {
  const source = useStrokeSource(tool, settings, step?.id ?? '')
  const shape = useMemo(
    (): StrokeSettings => ({ tool, ...settings, offset: NO_OFFSET }),
    [tool, settings],
  )
  return (
    <StrokeOverlay
      documentId={documentId}
      step={step}
      settings={shape}
      source={source}
      label={label}
      description={description}
    />
  )
}

/** The clone on the canvas: copies the layer's own pixels from its source. */
export function CloneOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const clone = useUiStore((state) => state.clone)
  return (
    <SampledOverlay
      documentId={documentId}
      step={step}
      tool="clone"
      settings={clone}
      label="Clone on the layer"
      description="Alt-click to set the source, then drag to copy from it. Escape drops the stroke being drawn."
    />
  )
}

/** The heal on the canvas: copies from its source and blends the copy in. */
export function HealOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const heal = useUiStore((state) => state.heal)
  return (
    <SampledOverlay
      documentId={documentId}
      step={step}
      tool="heal"
      settings={heal}
      label="Heal on the layer"
      description="Alt-click to set the source, then drag to heal from it. Escape drops the stroke being drawn."
    />
  )
}
