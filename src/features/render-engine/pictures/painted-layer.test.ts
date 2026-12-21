import { describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'
import { markGrowth } from '@/features/painting/stroke-growth'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { paintedLayer } from '@/features/render-engine/pictures/painted-layer'
import type { PaintedStroke } from '@/features/render-engine/pictures/painted-layer'
import { wholeArea } from '@/features/render-engine/pictures/level-picture'
import type { DrawnRegion } from '@/features/render-engine/pictures/level-picture'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  LaidNode,
  StrokesNode,
} from '@/features/render-engine/render-graph'
import {
  recordingLeveledPicture,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'
import { brushStroke } from '@/test/strokes'
import {
  ERASER_VERSION,
  PAINT_VERSION,
  SMUDGE_VERSION,
} from '@/features/render-engine/versions/stroke-versions'

const CANVAS = recordingPicture('canvas', { width: 400, height: 300 })
const IMAGE = recordingLeveledPicture('image', { width: 200, height: 150 })
const SETTINGS = { ...DEFAULT_LAYER_SETTINGS, fit: 'original' as const }
const CLIP: Stroke['clip'] = [
  [0, 0],
  [400, 0],
  [400, 300],
  [0, 300],
]

function paint(index: number, y = 150): PaintedStroke {
  return {
    stroke: {
      tool: 'paint',
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      colour: '#ff0000',
      brush: { size: 10, hardness: 100, opacity: 100, flow: 100, spacing: 25 },
      points: [
        [120, y, 1],
        [280, y, 1],
      ],
      clip: CLIP,
    },
    digest: `paint-${index}`,
    version: PAINT_VERSION,
  }
}

function eraser(): PaintedStroke {
  const { stroke } = paint(90)
  if (stroke.tool !== 'paint') throw new Error('Not paint.')
  const { colour: _colour, ...rest } = stroke
  return {
    stroke: { ...rest, tool: 'eraser' },
    digest: 'eraser',
    version: ERASER_VERSION,
  }
}

function smudge(): PaintedStroke {
  return {
    stroke: {
      tool: 'smudge',
      id: '00000000-0000-4000-8000-000000000099',
      strength: 80,
      brush: { size: 20, hardness: 50, spacing: 25 },
      points: [
        [150, 150, 1],
        [250, 150, 1],
      ],
      clip: CLIP,
    },
    digest: 'smudge',
    version: SMUDGE_VERSION,
  }
}

function strokesNodes(region: DrawnRegion): StrokesNode[] {
  const found = new Map<string, StrokesNode>()
  for (const node of region.nodes) {
    if (node.kind === RenderNodeKind.Strokes) found.set(node.key, node)
  }
  return [...found.values()]
}

function laidNodes(region: DrawnRegion): LaidNode[] {
  const found = new Map<string, LaidNode>()
  for (const node of region.nodes) {
    if (node.kind === RenderNodeKind.Laid) found.set(node.key, node)
  }
  return [...found.values()]
}

/** The stroke drawn further, inside the image so the surface stays as it was: more points, under a new digest, as each change of the stroke being drawn is. */
function drawnFurther(painted: PaintedStroke): PaintedStroke {
  const stroke = brushStroke(painted.stroke)
  return {
    ...painted,
    stroke: { ...stroke, points: [...stroke.points, [250, 170, 1]] },
    digest: `${painted.digest}/further`,
  }
}

function whole(
  strokes: ReadonlyArray<PaintedStroke>,
  image = IMAGE,
): DrawnRegion {
  const picture = paintedLayer(CANVAS, image, strokes, SETTINGS, 0)
  return picture.region(wholeArea(picture.drawn))
}

describe('a painted layer as the engines draw it', () => {
  it('leaves the canvas as it is when its painting draws nothing', () => {
    expect(paintedLayer(CANVAS, undefined, [eraser()], SETTINGS, 0)).toBe(
      CANVAS,
    )
    expect(paintedLayer(CANVAS, undefined, [smudge()], SETTINGS, 0)).toBe(
      CANVAS,
    )
  })

  it('lays each stroke of a group before its last unrounded on the one before it, a node each, and lays the last on them', () => {
    const region = whole([paint(1), paint(2, 160), paint(3, 170)])
    const [first, second, ...more] = strokesNodes(region)
    const [last, ...others] = laidNodes(region)
    expect(more).toEqual([])
    expect(others).toEqual([])
    expect(first?.unrounded).toBe(true)
    expect(first?.draws).toHaveLength(1)
    expect(second?.unrounded).toBe(true)
    expect(second?.draws).toHaveLength(1)
    expect(second?.input).toBe(first?.key)
    expect(last?.input).toBe(second?.key)
    expect(last?.draw).toBeDefined()
    expect(IMAGE.levels).toContain(0)
  })

  it('keeps what the strokes before left when a stroke is added, so a new stroke lays only the one before it, however many its group has', () => {
    const strokes = Array.from({ length: CHECKPOINT_EVERY }, (_, index) =>
      paint(index, 100 + index * 5),
    )
    for (let count = 2; count < CHECKPOINT_EVERY; count += 1) {
      const before = strokesNodes(whole(strokes.slice(0, count)))
      const after = strokesNodes(whole(strokes.slice(0, count + 1)))
      const added = after.at(-1)

      expect(before).toHaveLength(count - 1)
      expect(after.slice(0, -1).map((node) => node.key)).toEqual(
        before.map((node) => node.key),
      )
      expect(added?.input).toBe(before.at(-1)?.key)
      expect(added?.draws).toHaveLength(1)
    }
  })

  it('lays a stroke alone in its group straight on the picture under it', () => {
    const region = whole([paint(1)])
    expect(strokesNodes(region)).toEqual([])
    expect(laidNodes(region)).toHaveLength(1)
  })

  it('draws each group of strokes on the one before it, so each is kept as a checkpoint', () => {
    const strokes = Array.from({ length: CHECKPOINT_EVERY + 1 }, (_, index) =>
      paint(index, 100 + index * 5),
    )
    const region = whole(strokes)
    const held = strokesNodes(region)
    const [first, second] = laidNodes(region)
    expect(held).toHaveLength(CHECKPOINT_EVERY - 1)
    expect(first?.input).toBe(held.at(-1)?.key)
    expect(second?.input).toBe(first?.key)
  })

  it('keeps the key of a group however many strokes come after it, so only the newest group is drawn again', () => {
    const strokes = Array.from({ length: CHECKPOINT_EVERY + 2 }, (_, index) =>
      paint(index, 100 + index * 5),
    )
    const [before] = laidNodes(whole(strokes.slice(0, CHECKPOINT_EVERY + 1)))
    const region = whole(strokes)
    const [after, last] = laidNodes(region)
    expect(after?.key).toBe(before?.key)
    expect(strokesNodes(region).at(-1)?.draws).toHaveLength(1)
    expect(last?.input).toBe(strokesNodes(region).at(-1)?.key)
  })

  it('keeps the unrounded strokes before the last while the last is drawn further, so only the last is laid again, in the same series', () => {
    const line = {}
    const drawing = paint(2, 160)
    const further = drawnFurther(drawing)
    const settled = brushStroke(drawing.stroke).points.length
    markGrowth(drawing.stroke, { line, settled })
    markGrowth(further.stroke, { line, settled })
    const before = whole([paint(1), drawing])
    const after = whole([paint(1), further])
    expect(strokesNodes(after).map((node) => node.key)).toEqual(
      strokesNodes(before).map((node) => node.key),
    )
    const [was] = laidNodes(before)
    const [now] = laidNodes(after)
    expect(now?.key).not.toBe(was?.key)
    expect(now?.series).toBe(was?.series)
  })

  it('puts a stroke that is not being drawn in a series of its own, so a change of it is never sent without dabs it may not start with', () => {
    const [was] = laidNodes(whole([paint(1), paint(2, 160)]))
    const [now] = laidNodes(whole([paint(1), drawnFurther(paint(2, 160))]))
    expect(now?.series).not.toBe(was?.series)
  })

  it('puts each stroke in a series of its own, so no stroke draws on the dabs of another', () => {
    const [one] = laidNodes(whole([paint(1)]))
    const [other] = laidNodes(whole([paint(2)]))
    expect(other?.series).not.toBe(one?.series)
  })

  it('keeps the key of a region a later stroke of its group does not reach, so only the regions it paints are drawn again', () => {
    const picture = (strokes: ReadonlyArray<PaintedStroke>) =>
      paintedLayer(CANVAS, IMAGE, strokes, SETTINGS, 0)
    const band = (strokes: ReadonlyArray<PaintedStroke>, top: number) => {
      const drawn = picture(strokes)
      return drawn.region({
        left: 0,
        top,
        width: drawn.drawn.width,
        height: 50,
      })
    }
    const first = paint(1, 90)
    const later = paint(2, 210)

    expect(band([first, later], 60).drawn.key).toBe(band([first], 60).drawn.key)
    expect(strokesNodes(band([first, later], 60))).toEqual([])
    expect(band([first, later], 185).drawn.key).not.toBe(
      band([first], 185).drawn.key,
    )
  })

  it('names a group by everything painted up to it', () => {
    const [one] = laidNodes(whole([paint(1)]))
    const [other] = laidNodes(whole([paint(1, 155)]))
    const [recoloured] = laidNodes(
      whole([
        {
          ...paint(1),
          stroke: { ...paint(1).stroke, colour: '#00ff00' } as Stroke,
        },
      ]),
    )
    expect(other?.key).not.toBe(one?.key)
    expect(recoloured?.key).not.toBe(one?.key)
  })

  it('names a region by what its last stroke draws in it, so a stroke being drawn leaves the regions its new dabs do not reach as they were, and only the region under the pen is drawn again', () => {
    const part = (strokes: ReadonlyArray<PaintedStroke>, left: number) =>
      paintedLayer(CANVAS, IMAGE, strokes, SETTINGS, 0).region({
        left,
        top: 60,
        width: 100,
        height: 120,
      })
    const stroke = paint(1, 90)
    const further = drawnFurther(stroke)

    expect(laidNodes(part([stroke], 100))).toHaveLength(1)
    expect(part([further], 100).drawn.key).toBe(part([stroke], 100).drawn.key)
    expect(part([further], 200).drawn.key).not.toBe(
      part([stroke], 200).drawn.key,
    )
  })

  it('smudges the whole part it works on once, each region taking its part of it', () => {
    const picture = paintedLayer(
      CANVAS,
      IMAGE,
      [paint(1), smudge()],
      SETTINGS,
      0,
    )
    const half = Math.floor(picture.drawn.width / 2)
    const left = picture.region({
      left: 0,
      top: 0,
      width: half,
      height: picture.drawn.height,
    })
    const right = picture.region({
      left: half,
      top: 0,
      width: picture.drawn.width - half,
      height: picture.drawn.height,
    })
    const smudged = (region: DrawnRegion) =>
      strokesNodes(region).filter((node) => node.draws?.[0]?.kind === 'smudge')
    expect(smudged(left).map((node) => node.key)).toEqual(
      smudged(right).map((node) => node.key),
    )
    expect(smudged(left)).toHaveLength(1)
  })

  it('draws the painting of an empty layer on a see-through surface as big as its paint', () => {
    const picture = paintedLayer(CANVAS, undefined, [paint(1)], SETTINGS, 0)
    expect(picture).not.toBe(CANVAS)
    expect(laidNodes(picture.region(wholeArea(picture.drawn)))).toHaveLength(1)
  })
})
