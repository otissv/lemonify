import {
  RiCheckboxBlankCircleLine,
  RiCheckboxBlankLine,
  RiMagicLine,
  RiPenNibLine,
  RiShapeLine,
} from '@remixicon/react'
import { lazy } from 'react'

import {
  LASSO_TOOL_GROUP,
  MARQUEE_TOOL_GROUP,
} from '@/features/layer-tools/layer-tool-groups'
import type {
  LayerToolDefinition,
  LayerToolGroupDefinition,
} from '@/features/layer-tools/layer-tool'
import { pixelLayerToolReason } from '@/features/painting/pixel-layer-tool'
import {
  EllipseSelectOptions,
  LassoOptions,
  PolygonLassoOptions,
  RectangleSelectOptions,
  WandOptions,
} from '@/features/painting/select-options'

const SELECT_REASON = pixelLayerToolReason('Select a pixel layer to select on.')

const overlays = {
  rectangle: lazy(() =>
    import('@/features/painting/selection-overlays').then((module) => ({
      default: module.RectangleSelectOverlay,
    })),
  ),
  ellipse: lazy(() =>
    import('@/features/painting/selection-overlays').then((module) => ({
      default: module.EllipseSelectOverlay,
    })),
  ),
  lasso: lazy(() =>
    import('@/features/painting/selection-overlays').then((module) => ({
      default: module.LassoOverlay,
    })),
  ),
  polygon: lazy(() =>
    import('@/features/painting/selection-overlays').then((module) => ({
      default: module.PolygonLassoOverlay,
    })),
  ),
  wand: lazy(() =>
    import('@/features/painting/selection-overlays').then((module) => ({
      default: module.WandOverlay,
    })),
  ),
}

export const RECTANGLE_SELECT_TOOL: LayerToolDefinition = {
  id: 'select-rectangle',
  label: 'Rectangular marquee',
  Icon: RiCheckboxBlankLine,
  unusableReason: SELECT_REASON,
  Options: RectangleSelectOptions,
  Overlay: overlays.rectangle,
}

export const ELLIPSE_SELECT_TOOL: LayerToolDefinition = {
  id: 'select-ellipse',
  label: 'Elliptical marquee',
  Icon: RiCheckboxBlankCircleLine,
  unusableReason: SELECT_REASON,
  Options: EllipseSelectOptions,
  Overlay: overlays.ellipse,
}

export const LASSO_TOOL: LayerToolDefinition = {
  id: 'lasso',
  label: 'Lasso',
  Icon: RiPenNibLine,
  unusableReason: SELECT_REASON,
  Options: LassoOptions,
  Overlay: overlays.lasso,
}

export const POLYGON_LASSO_TOOL: LayerToolDefinition = {
  id: 'polygon-lasso',
  label: 'Polygonal lasso',
  Icon: RiShapeLine,
  unusableReason: SELECT_REASON,
  Options: PolygonLassoOptions,
  Overlay: overlays.polygon,
}

/** Selects the area of similar colour around a click (decision 37 of the painting to-do). */
export const WAND_TOOL: LayerToolDefinition = {
  id: 'wand',
  label: 'Magic wand',
  Icon: RiMagicLine,
  unusableReason: SELECT_REASON,
  Options: WandOptions,
  Overlay: overlays.wand,
}

/** The rectangular and elliptical marquees under one toolbar button, as in Photoshop (decision 38 of the painting to-do). */
export const MARQUEE_TOOLS: LayerToolGroupDefinition = {
  ...MARQUEE_TOOL_GROUP,
  tools: [RECTANGLE_SELECT_TOOL, ELLIPSE_SELECT_TOOL],
}

/** The lasso and the polygonal lasso under one toolbar button. */
export const LASSO_TOOLS: LayerToolGroupDefinition = {
  ...LASSO_TOOL_GROUP,
  tools: [LASSO_TOOL, POLYGON_LASSO_TOOL],
}
