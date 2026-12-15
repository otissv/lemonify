import { create } from 'zustand'

import {
  MAX_AREA_RADIUS,
  MAX_AREA_SHAPES,
  MAX_STROKE_POINTS,
} from '@/features/ai/object-area'
import type {
  AreaPoint,
  AreaStroke,
  ObjectArea,
} from '@/features/ai/object-area'

export const DEFAULT_AREA_BRUSH_SIZE = 40
export const MIN_AREA_BRUSH_SIZE = 1
export const MAX_AREA_BRUSH_SIZE = MAX_AREA_RADIUS * 2

/** What is painted for Object removal or generative fill on a document: the pixel layer it is on, and its strokes in the layer's own coordinates. */
export interface PaintedArea {
  layerId: string
  strokes: ReadonlyArray<AreaStroke>
}

interface PaintedAreaData {
  /** The brush's width, in the layer's own pixels. */
  brushSize: number
  areas: Readonly<Record<string, PaintedArea | undefined>>
}

interface PaintedAreaActions {
  setBrushSize: (size: number) => void
  /** Starts a stroke on `layerId`; painting on another layer than before starts the area again. */
  beginStroke: (documentId: string, layerId: string, point: AreaPoint) => void
  extendStroke: (documentId: string, point: AreaPoint) => void
  /** Takes back the last stroke. */
  undo: (documentId: string) => void
  clear: (documentId: string) => void
}

export type PaintedAreaState = PaintedAreaData & PaintedAreaActions

export const INITIAL_PAINTED_AREA_STATE: Readonly<PaintedAreaData> = {
  brushSize: DEFAULT_AREA_BRUSH_SIZE,
  areas: {},
}

/** The area painted on `layerId` as the core takes it, or undefined when nothing is painted there. */
export function areaOf(
  painted: PaintedArea | undefined,
  layerId: string,
): ObjectArea | undefined {
  if (painted === undefined || painted.layerId !== layerId) return undefined
  if (painted.strokes.length === 0) return undefined
  return { strokes: [...painted.strokes], rectangles: [] }
}

function extended(stroke: AreaStroke, point: AreaPoint): AreaStroke {
  const last = stroke.points.at(-1)
  if (last !== undefined && last.x === point.x && last.y === point.y)
    return stroke
  if (stroke.points.length >= MAX_STROKE_POINTS) return stroke
  return { ...stroke, points: [...stroke.points, point] }
}

/**
 * The area Object removal and generative fill fill (AI tools decisions 18 and
 * 104), painted with the brush they share on the canvas and shared with their
 * options in the sidebar, per document, so an area painted with one tool can
 * be filled with the other. It is about the screen only until Apply or
 * Generate sends it to the core, so it is never saved.
 */
export const usePaintedAreaStore = create<PaintedAreaState>()((set) => {
  function change(
    documentId: string,
    update: (painted: PaintedArea) => PaintedArea | undefined,
  ): void {
    set(({ areas }) => {
      const painted = areas[documentId]
      if (painted === undefined) return {}
      return { areas: { ...areas, [documentId]: update(painted) } }
    })
  }

  return {
    ...INITIAL_PAINTED_AREA_STATE,
    setBrushSize: (size) => {
      set({
        brushSize: Math.min(
          MAX_AREA_BRUSH_SIZE,
          Math.max(MIN_AREA_BRUSH_SIZE, size),
        ),
      })
    },
    beginStroke: (documentId, layerId, point) => {
      set(({ areas, brushSize }) => {
        const painted = areas[documentId]
        const strokes =
          painted === undefined || painted.layerId !== layerId
            ? []
            : painted.strokes
        if (strokes.length >= MAX_AREA_SHAPES) return {}
        const stroke = { radius: brushSize / 2, points: [point] }
        return {
          areas: {
            ...areas,
            [documentId]: { layerId, strokes: [...strokes, stroke] },
          },
        }
      })
    },
    extendStroke: (documentId, point) => {
      change(documentId, (painted) => {
        const last = painted.strokes.at(-1)
        if (last === undefined) return painted
        const next = extended(last, point)
        if (next === last) return painted
        return { ...painted, strokes: [...painted.strokes.slice(0, -1), next] }
      })
    },
    undo: (documentId) => {
      change(documentId, (painted) =>
        painted.strokes.length <= 1
          ? undefined
          : { ...painted, strokes: painted.strokes.slice(0, -1) },
      )
    },
    clear: (documentId) => {
      change(documentId, () => undefined)
    },
  }
})
