import { useCallback } from 'react'
import type { ComponentType } from 'react'

import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { PaintColour } from '@/features/painting/brush-options'
import type { ShapeSettings } from '@/features/painting/brush-settings'
import {
  BrushSliders,
  ClearPainting,
  ToolHint,
  ToolSwitch,
} from '@/features/painting/stroke-tool-options'
import type { ShapeKind } from '@/features/painting/shapes'
import { useUiStore } from '@/store/ui-store'

const KIND_HINTS: Readonly<Record<ShapeKind, string>> = {
  line: 'Drag from one end of the line to the other.',
  polyline:
    'Click each point; double-click or press Enter to finish, Escape to drop it.',
  rectangle: 'Drag from one corner of the rectangle to the opposite one.',
  ellipse: 'Drag across the box the ellipse fills.',
  curve:
    'Click four points: where the curve starts, two control points that pull it, and where it ends.',
}

interface ShapeSwitchesProps {
  kind: ShapeKind
  settings: ShapeSettings
  onChange: (changes: Partial<ShapeSettings>) => void
}

/** Whether a polyline goes back to its first point, and whether a shape that closes is filled; a line and a curve never close, so they have neither. */
function ShapeSwitches({
  kind,
  settings,
  onChange,
}: ShapeSwitchesProps): React.JSX.Element | null {
  const handleClosed = useCallback(
    (next: boolean): void => {
      onChange({ closed: next })
    },
    [onChange],
  )
  const handleFill = useCallback(
    (next: boolean): void => {
      onChange({ fill: next })
    },
    [onChange],
  )

  if (kind === 'line' || kind === 'curve') return null
  const closes = kind !== 'polyline' || settings.closed
  return (
    <>
      {kind === 'polyline' ? (
        <ToolSwitch
          label="Closed"
          checked={settings.closed}
          onCheckedChange={handleClosed}
        />
      ) : null}
      <ToolSwitch
        label="Fill"
        checked={settings.fill && closes}
        disabled={!closes}
        onCheckedChange={handleFill}
      />
    </>
  )
}

interface ShapeOptionsProps extends LayerToolOptionsProps {
  /** The shape the tool draws. */
  kind: ShapeKind
}

/** A shape tool's settings in the Tool options tab (decision 8 of the agent painting to-do): how its shape is drawn, filled or not, its own colour and brush, and clearing the layer's painting. */
export function ShapeOptions({
  documentId,
  kind,
}: ShapeOptionsProps): React.JSX.Element {
  const settings = useUiStore((state) => state.shapes[kind])
  const setShape = useUiStore((state) => state.setShape)
  const handleChange = useCallback(
    (changes: Partial<ShapeSettings>): void => {
      setShape(kind, changes)
    },
    [kind, setShape],
  )

  return (
    <div className="flex flex-col gap-4">
      <ToolHint>{KIND_HINTS[kind]}</ToolHint>
      <ShapeSwitches kind={kind} settings={settings} onChange={handleChange} />
      <PaintColour hex={settings.colour} onChange={handleChange} />
      <BrushSliders settings={settings} onChange={handleChange} />
      <ClearPainting documentId={documentId} />
    </div>
  )
}

function RectangleOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  return <ShapeOptions documentId={documentId} kind="rectangle" />
}

function EllipseOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  return <ShapeOptions documentId={documentId} kind="ellipse" />
}

function LineOptions({ documentId }: LayerToolOptionsProps): React.JSX.Element {
  return <ShapeOptions documentId={documentId} kind="line" />
}

function PolylineOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  return <ShapeOptions documentId={documentId} kind="polyline" />
}

function CurveOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  return <ShapeOptions documentId={documentId} kind="curve" />
}

/** Each shape tool's options, by the shape it draws. */
export const SHAPE_KIND_OPTIONS: Readonly<
  Record<ShapeKind, ComponentType<LayerToolOptionsProps>>
> = {
  rectangle: RectangleOptions,
  ellipse: EllipseOptions,
  line: LineOptions,
  polyline: PolylineOptions,
  curve: CurveOptions,
}
