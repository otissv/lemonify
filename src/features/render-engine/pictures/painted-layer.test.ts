import { describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { paintedLayer } from '@/features/render-engine/pictures/painted-layer'
import type { PaintedStroke } from '@/features/render-engine/pictures/painted-layer'
import { wholeArea } from '@/features/render-engine/pictures/level-picture'
import type { DrawnRegion } from '@/features/render-engine/pictures/level-picture'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { StrokesNode } from '@/features/render-engine/render-graph'
import {
  recordingLeveledPicture,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'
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

  it('draws a group of strokes in one node, on its image sized as the base', () => {
    const [node, ...more] = strokesNodes(whole([paint(1), paint(2, 160)]))
    expect(more).toEqual([])
    expect(node?.draws).toHaveLength(2)
    expect(IMAGE.levels).toContain(0)
  })

  it('draws each group of strokes in a node of its own, on the one before it, so each is kept as a checkpoint', () => {
    const strokes = Array.from({ length: CHECKPOINT_EVERY + 1 }, (_, index) =>
      paint(index, 100 + index * 5),
    )
    const [first, second] = strokesNodes(whole(strokes))
    expect(first?.draws).toHaveLength(CHECKPOINT_EVERY)
    expect(second?.draws).toHaveLength(1)
    expect(second?.input).toBe(first?.key)
  })

  it('keeps the key of a group however many strokes come after it, so only the newest group is drawn again', () => {
    const strokes = Array.from({ length: CHECKPOINT_EVERY + 2 }, (_, index) =>
      paint(index, 100 + index * 5),
    )
    const [before] = strokesNodes(whole(strokes.slice(0, CHECKPOINT_EVERY + 1)))
    const [after, last] = strokesNodes(whole(strokes))
    expect(after?.key).toBe(before?.key)
    expect(last?.draws).toHaveLength(2)
  })

  it('keeps the key of a region a later stroke of its group does not reach, so only the regions it paints are drawn again', () => {
    const picture = (strokes: ReadonlyArray<PaintedStroke>) =>
      paintedLayer(CANVAS, IMAGE, strokes, SETTINGS, 0)
    const top = (strokes: ReadonlyArray<PaintedStroke>) => {
      const drawn = picture(strokes)
      return strokesNodes(
        drawn.region({
          left: 0,
          top: 60,
          width: drawn.drawn.width,
          height: 50,
        }),
      )
    }
    const bottom = (strokes: ReadonlyArray<PaintedStroke>) => {
      const drawn = picture(strokes)
      return strokesNodes(
        drawn.region({
          left: 0,
          top: 185,
          width: drawn.drawn.width,
          height: 50,
        }),
      )
    }
    const first = paint(1, 90)
    const later = paint(2, 210)

    expect(top([first, later]).map((node) => node.key)).toEqual(
      top([first]).map((node) => node.key),
    )
    expect(top([first, later])[0]?.draws).toHaveLength(1)
    expect(bottom([first, later]).map((node) => node.key)).not.toEqual(
      bottom([first]).map((node) => node.key),
    )
  })

  it('names a group by everything painted up to it', () => {
    const [one] = strokesNodes(whole([paint(1)]))
    const [other] = strokesNodes(whole([{ ...paint(1), digest: 'another' }]))
    expect(other?.key).not.toBe(one?.key)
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
    expect(strokesNodes(picture.region(wholeArea(picture.drawn)))).toHaveLength(
      1,
    )
  })
})
