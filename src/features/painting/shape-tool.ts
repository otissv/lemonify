import {
  RiCircleLine,
  RiLineChartLine,
  RiPenNibLine,
  RiRectangleLine,
  RiSubtractLine,
} from '@remixicon/react'
import type { RemixiconComponentType } from '@remixicon/react'
import { lazy } from 'react'

import { SHAPE_TOOL_GROUP } from '@/features/layer-tools/layer-tool-groups'
import type {
  LayerToolDefinition,
  LayerToolGroupDefinition,
} from '@/features/layer-tools/layer-tool'
import { imageLayerToolReason } from '@/features/painting/image-layer-tool'
import { SHAPE_KIND_OPTIONS } from '@/features/painting/shape-options'
import type { ShapeKind } from '@/features/painting/shapes'

/** A tool drawing one shape on the selected image layer, its outline or, for a shape that closes, filled (decisions 3, 4 and 8 of the agent painting to-do). */
function shapeTool(
  kind: ShapeKind,
  label: string,
  Icon: RemixiconComponentType,
): LayerToolDefinition {
  return {
    id: kind,
    label,
    Icon,
    unusableReason: imageLayerToolReason('Select an image layer to draw on.'),
    Options: SHAPE_KIND_OPTIONS[kind],
    Overlay: lazy(() =>
      import('@/features/painting/shape-overlay').then(
        ({ SHAPE_KIND_OVERLAYS }) => ({ default: SHAPE_KIND_OVERLAYS[kind] }),
      ),
    ),
  }
}

export const RECTANGLE_TOOL = shapeTool(
  'rectangle',
  'Rectangle',
  RiRectangleLine,
)
export const ELLIPSE_TOOL = shapeTool('ellipse', 'Ellipse', RiCircleLine)
export const LINE_TOOL = shapeTool('line', 'Line', RiSubtractLine)
export const POLYLINE_TOOL = shapeTool('polyline', 'Polyline', RiLineChartLine)
export const CURVE_TOOL = shapeTool('curve', 'Curve', RiPenNibLine)

/** The shape tools, under one toolbar button (decisions 8 and 9 of the agent painting to-do). */
export const SHAPE_TOOLS: LayerToolGroupDefinition = {
  ...SHAPE_TOOL_GROUP,
  tools: [RECTANGLE_TOOL, ELLIPSE_TOOL, LINE_TOOL, POLYLINE_TOOL, CURVE_TOOL],
}
