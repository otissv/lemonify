import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { canvasClip, layerFrame } from '@/features/painting/layer-space'
import { shapeCorners } from '@/features/painting/shapes'
import type { Selection } from '@/features/painting/selection'
import type {
  AppliedMask,
  BucketStroke,
  GradientStroke,
  Brush,
  SmudgeBrush,
  Stroke,
  StrokePoint,
  StrokeSampling,
} from '@/features/painting/stroke'
import type { Size } from '@/features/pipeline/layer-geometry'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
import type {
  PaintStroke,
  PlanLayer,
} from '@/features/pipeline/plan/plan-steps'
import {
  compareWithSharp,
  compareZoomedOut,
} from '@/features/render-engine/parity'
import type { Renderer } from '@/features/render-engine/renderer'
import {
  enginesUnderTest,
  startRenderer,
} from '@/features/render-engine/testing/browser/engines-under-test'
import { drawRender } from '@/features/render-engine/testing/browser/plan-drawing'
import { pixelsOf } from '@/features/render-engine/testing/browser/sharp-reference'
import { SharpPicture } from '@/features/render-engine/testing/sharp-picture'
import type { SharpRender } from '@/features/render-engine/testing/sharp-picture'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

const PICTURE_SIZES: Readonly<Record<SharpPicture, Size>> = {
  [SharpPicture.Scene]: { width: 320, height: 240 },
  [SharpPicture.Cutout]: { width: 320, height: 240 },
  [SharpPicture.Overlay]: { width: 160, height: 120 },
  [SharpPicture.Fade]: { width: 256, height: 96 },
}

const CANVAS = SharpPicture.Scene

const HARD: Brush = {
  size: 24,
  hardness: 100,
  opacity: 100,
  flow: 100,
  spacing: 10,
}

type StrokeShape = (
  | { tool: 'paint'; colour: string; brush: Brush; points: StrokePoint[] }
  | { tool: 'eraser'; brush: Brush; points: StrokePoint[] }
  | {
      tool: 'smudge'
      strength: number
      brush: SmudgeBrush
      points: StrokePoint[]
    }
  | {
      tool: 'clone' | 'heal'
      brush: Brush
      offset: [number, number]
      sampling: StrokeSampling
      points: StrokePoint[]
    }
  | {
      tool: 'fill'
      colour: string
      opacity: number
      outline: Array<[number, number]>
    }
  | Omit<GradientStroke, 'id' | 'clip'>
  | Omit<BucketStroke, 'id' | 'clip'>
  | { tool: 'clear' }
  | { tool: 'clear'; applied: Omit<AppliedMask, 'over'>; pinned: boolean }
) & { selection?: Selection }

interface PaintedCase {
  name: string
  /** The layer's image; an empty layer when absent. */
  image?: SharpPicture
  settings: Partial<LayerSettings>
  strokes: ReadonlyArray<StrokeShape>
}

function settingsOf(changes: Partial<LayerSettings>): LayerSettings {
  return { ...DEFAULT_LAYER_SETTINGS, ...changes }
}

/** A path through these places, the pen's pressure going from `from` to `to`. */
function path(
  places: ReadonlyArray<readonly [number, number]>,
  from = 1,
  to = from,
): StrokePoint[] {
  return places.map(([x, y], index) => [
    x,
    y,
    from + ((to - from) * index) / Math.max(1, places.length - 1),
  ])
}

/** The strokes as the editor saves them: each cut to the canvas as the layer sits on it. */
function painting(test: PaintedCase): PaintStroke[] {
  const canvas = PICTURE_SIZES[CANVAS]
  const image = test.image === undefined ? undefined : PICTURE_SIZES[test.image]
  const clip = canvasClip(
    canvas,
    layerFrame(canvas, image, settingsOf(test.settings)),
  )
  const [a, b, c, d] = clip
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined
  ) {
    throw new Error('A clip has four corners.')
  }
  return test.strokes.map((shape, index): PaintStroke => {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    const stroke: Stroke =
      'applied' in shape
        ? {
            tool: 'clear',
            id,
            clip: [a, b, c, d],
            mask: shape.pinned
              ? { ...shape.applied, over: [a, b, c, d] }
              : shape.applied,
          }
        : { ...shape, id, clip: [a, b, c, d] }
    return { stroke, digest: `${test.name}/${index}` }
  })
}

function renderOf(test: PaintedCase): SharpRender {
  const layer: PlanLayer = {
    kind: 'layer',
    ...settingsOf(test.settings),
    ...(test.image === undefined ? {} : { path: test.image }),
    painting: painting(test),
  }
  return { input: { kind: 'file', path: CANVAS }, steps: [layer] }
}

const ZIGZAG = path([
  [90, 80],
  [150, 150],
  [200, 70],
  [250, 160],
])

/** Twenty strokes, more than one checkpoint's worth, each tool in turn. */
function manyStrokes(): StrokeShape[] {
  const strokes: StrokeShape[] = []
  for (let index = 0; index < 20; index += 1) {
    const y = 60 + index * 6
    const across = path(
      [
        [70 + index * 3, y],
        [250 - index * 2, y + 30],
      ],
      0.6,
      1,
    )
    if (index === 6 || index === 13) {
      strokes.push({
        tool: index === 6 ? 'clone' : 'heal',
        brush: { ...HARD, size: 16, hardness: 50, flow: 80 },
        offset: [-20, 15],
        sampling: index === 6 ? 'live' : 'before',
        points: across,
      })
    } else if (index % 5 === 4) {
      strokes.push({
        tool: 'smudge',
        strength: 70,
        brush: { size: 18, hardness: 40, spacing: 12 },
        points: across,
      })
    } else if (index % 3 === 2) {
      strokes.push({
        tool: 'eraser',
        brush: { ...HARD, size: 10, hardness: 60, flow: 70 },
        points: across,
      })
    } else {
      const colours = ['#e74c3c', '#f1c40f', '#2ecc71', '#3498db']
      strokes.push({
        tool: 'paint',
        colour: colours[index % colours.length] ?? '#000000',
        brush: { ...HARD, size: 14, hardness: 70, flow: 60, opacity: 80 },
        points: across,
      })
    }
  }
  return strokes
}

/** A clone or heal along a path across the image, copying from `offset` away. */
function sampledStroke(
  tool: 'clone' | 'heal',
  sampling: StrokeSampling,
  brush: Brush,
  offset: [number, number],
): StrokeShape {
  return {
    tool,
    brush,
    offset,
    sampling,
    points: path([
      [150, 90],
      [190, 120],
      [230, 110],
    ]),
  }
}

const SOFT_SAMPLE: Brush = {
  size: 26,
  hardness: 40,
  opacity: 80,
  flow: 70,
  spacing: 10,
}

const SAMPLED_CASES: ReadonlyArray<PaintedCase> = (
  [
    ['clone', 'before'],
    ['clone', 'live'],
    ['heal', 'before'],
    ['heal', 'live'],
  ] as const
).flatMap(([tool, sampling]) => [
  {
    name: `${tool}s from the layer as ${sampling === 'before' ? 'it was' : 'it paints it'}, soft`,
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      { tool: 'paint', colour: '#e74c3c', brush: HARD, points: ZIGZAG },
      sampledStroke(tool, sampling, SOFT_SAMPLE, [-45.3, 12]),
    ],
  },
  {
    name: `${tool}s close to its own path, sampling ${sampling}, hard`,
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [sampledStroke(tool, sampling, HARD, [-9, 0])],
  },
  {
    name: `${tool}s from past its image, which grows the layer, sampling ${sampling}`,
    image: SharpPicture.Overlay,
    settings: { fit: 'original' },
    strokes: [sampledStroke(tool, sampling, SOFT_SAMPLE, [90, 40])],
  },
])

/** Heals whose area is larger than the solve takes, so it is solved on a coarser grid (`healSolveStep`). */
const LARGE_HEAL_CASES: ReadonlyArray<PaintedCase> = (
  ['before', 'live'] as const
).map((sampling) => ({
  name: `heals with a brush larger than the solve's grid, sampling ${sampling}`,
  image: SharpPicture.Overlay,
  settings: {},
  strokes: [
    { tool: 'paint', colour: '#e74c3c', brush: HARD, points: ZIGZAG },
    {
      tool: 'heal',
      brush: { ...SOFT_SAMPLE, size: 220 },
      offset: [30, 10],
      sampling,
      points: path([
        [110, 120],
        [210, 125],
      ]),
    },
  ],
}))

/** Fills of closed shapes (decision 4 of the agent painting to-do), on their own and between brush strokes, on a placed layer. */
const FILL_CASES: ReadonlyArray<PaintedCase> = [
  {
    name: 'fills an ellipse',
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      {
        tool: 'fill',
        colour: '#3498db',
        opacity: 100,
        outline: shapeCorners({
          kind: 'ellipse',
          centre: [160, 120],
          radii: [70, 40],
        }),
      },
    ],
  },
  {
    name: 'fills a closed polyline that crosses itself, faded, on a turned layer moved past the canvas edge',
    image: SharpPicture.Overlay,
    settings: { rotation: 25, x: 30, y: -20 },
    strokes: [
      {
        tool: 'fill',
        colour: '#9b59b6',
        opacity: 70,
        outline: shapeCorners({
          kind: 'polyline',
          closed: true,
          points: [
            [20, 20],
            [150, 110],
            [150, 20],
            [20, 110],
          ],
        }),
      },
    ],
  },
  {
    name: 'fills between brush strokes, in the order they were made',
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      { tool: 'paint', colour: '#e74c3c', brush: HARD, points: ZIGZAG },
      {
        tool: 'fill',
        colour: '#f1c40f',
        opacity: 85,
        outline: shapeCorners({
          kind: 'rectangle',
          from: [120, 90],
          to: [230, 170],
        }),
      },
      {
        tool: 'eraser',
        brush: { ...HARD, size: 16 },
        points: path([
          [100, 130],
          [260, 130],
        ]),
      },
    ],
  },
]

/** Gradients and bucket fills (decisions 34 and 40 of the painting to-do), whose pixels are worked out for the part drawn as a fill's are. */
const AREA_CASES: ReadonlyArray<PaintedCase> = [
  {
    name: 'blends a linear gradient of three stops over the layer',
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      {
        tool: 'gradient',
        type: 'linear',
        from: [40, 30],
        to: [280, 200],
        stops: [
          { colour: '#e74c3c', at: 0 },
          { colour: '#f1c40f', at: 40 },
          { colour: '#3498db', at: 100 },
        ],
        opacity: 100,
      },
    ],
  },
  {
    name: 'blends a faded radial gradient on a turned layer moved past the canvas edge',
    image: SharpPicture.Overlay,
    settings: { rotation: 25, x: 30, y: -20 },
    strokes: [
      {
        tool: 'gradient',
        type: 'radial',
        from: [80, 60],
        to: [160, 60],
        stops: [
          { colour: '#ffffff', at: 0 },
          { colour: '#9b59b6', at: 100 },
        ],
        opacity: 65,
      },
    ],
  },
  {
    name: 'fills a bucket area between brush strokes, in the order they were made',
    image: SharpPicture.Overlay,
    settings: { scale: 70 },
    strokes: [
      { tool: 'paint', colour: '#e74c3c', brush: HARD, points: ZIGZAG },
      {
        tool: 'bucket',
        colour: '#2ecc71',
        opacity: 90,
        at: [60, 60],
        tolerance: 20,
        contiguous: true,
        area: {
          top: 40,
          rows: Array.from({ length: 80 }, (_, row) => [
            30 + (row % 7),
            150 - (row % 11),
            170,
            200 + (row % 5),
          ]),
        },
      },
      {
        tool: 'eraser',
        brush: { ...HARD, size: 16 },
        points: path([
          [40, 80],
          [220, 90],
        ]),
      },
    ],
  },
]

const FEATHERED_BOX: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [60, 30], to: [200, 150] },
    },
    { op: 'feather', radius: 8 },
  ],
}

const RING: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'ellipse', centre: [130, 100], radii: [90, 70] },
    },
    {
      op: 'shape',
      mode: 'subtract',
      strength: 100,
      shape: { kind: 'ellipse', centre: [130, 100], radii: [40, 30] },
    },
    { op: 'grow', by: 3 },
  ],
}

const OUTSIDE_LASSO: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: {
        kind: 'lasso',
        points: [
          [50, 40],
          [210, 60],
          [180, 170],
          [70, 150],
        ],
      },
    },
    { op: 'invert' },
  ],
}

/** Strokes made under a selection (decision 41 of the painting to-do), which change pixels only where it covers them. */
const SELECTED_CASES: ReadonlyArray<PaintedCase> = [
  {
    name: 'clears a feathered selection of the image and the paint on it',
    image: SharpPicture.Overlay,
    settings: { rotation: 15 },
    strokes: [
      { tool: 'paint', colour: '#e74c3c', brush: HARD, points: ZIGZAG },
      { tool: 'clear', selection: FEATHERED_BOX },
    ],
  },
  {
    name: 'paints and erases only inside a feathered selection and a ring',
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      {
        tool: 'paint',
        colour: '#e74c3c',
        brush: HARD,
        points: ZIGZAG,
        selection: FEATHERED_BOX,
      },
      {
        tool: 'eraser',
        brush: { ...HARD, size: 30 },
        points: path([
          [20, 100],
          [260, 100],
        ]),
        selection: RING,
      },
    ],
  },
  {
    name: 'smudges only outside a lasso on a turned layer',
    image: SharpPicture.Overlay,
    settings: { rotation: 20, x: 25, y: -15 },
    strokes: [
      {
        tool: 'smudge',
        strength: 80,
        brush: { size: 24, hardness: 60, spacing: 10 },
        points: path([
          [40, 60],
          [220, 120],
        ]),
        selection: OUTSIDE_LASSO,
      },
    ],
  },
  {
    name: 'fills only outside a lasso on a turned layer',
    image: SharpPicture.Overlay,
    settings: { rotation: 20, x: 25, y: -15 },
    strokes: [
      {
        tool: 'fill',
        colour: '#2ecc71',
        opacity: 80,
        outline: [
          [30, 30],
          [240, 30],
          [240, 180],
          [30, 180],
        ],
        selection: OUTSIDE_LASSO,
      },
    ],
  },
]

/** Masks applied to a layer by a clear stroke (masks decision 15), which take it away where the mask hid it. */
const APPLIED_MASK: Omit<AppliedMask, 'over'> = {
  mask: {
    density: 85,
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'ellipse', centre: [120, 50], radii: [80, 30] },
      },
      { op: 'feather', radius: 5 },
      {
        op: 'gradient',
        mode: 'subtract',
        strength: 100,
        gradient: { type: 'linear', from: [0, 0], to: [256, 0] },
      },
    ],
  },
  canvas: PICTURE_SIZES[CANVAS],
}

const APPLIED_MASK_CASES: ReadonlyArray<PaintedCase> = [
  {
    name: 'applies a mask that followed a turned layer to its image and paint',
    image: SharpPicture.Overlay,
    settings: { rotation: 15 },
    strokes: [
      { tool: 'paint', colour: '#e74c3c', brush: HARD, points: ZIGZAG },
      { tool: 'clear', applied: APPLIED_MASK, pinned: false },
    ],
  },
  {
    name: 'applies a mask pinned to the canvas to a moved and scaled layer',
    image: SharpPicture.Overlay,
    settings: { x: 30, scale: 70 },
    strokes: [{ tool: 'clear', applied: APPLIED_MASK, pinned: true }],
  },
]

const PAINTED_CASES: ReadonlyArray<PaintedCase> = [
  ...APPLIED_MASK_CASES,
  ...SELECTED_CASES,
  ...AREA_CASES,
  ...FILL_CASES,
  ...SAMPLED_CASES,
  ...LARGE_HEAL_CASES,
  {
    name: 'paints with a hard brush',
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      { tool: 'paint', colour: '#e74c3c', brush: HARD, points: ZIGZAG },
    ],
  },
  {
    name: 'paints soft, light and thin with the pen',
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      {
        tool: 'paint',
        colour: '#2ecc71',
        brush: { size: 40, hardness: 20, opacity: 60, flow: 35, spacing: 5 },
        points: path(
          [
            [80, 70],
            [240, 170],
            [240, 70],
            [80, 170],
          ],
          0.2,
          1,
        ),
      },
    ],
  },
  {
    name: 'paints past its image, which grows the layer',
    image: SharpPicture.Overlay,
    settings: { fit: 'original' },
    strokes: [
      {
        tool: 'paint',
        colour: '#3498db',
        brush: { ...HARD, size: 30, hardness: 50 },
        points: path([
          [160, 120],
          [300, 40],
          [310, 220],
        ]),
      },
    ],
  },
  {
    name: 'erases its image and its paint alike',
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      {
        tool: 'paint',
        colour: '#f1c40f',
        brush: { ...HARD, size: 36 },
        points: path([
          [70, 120],
          [250, 120],
        ]),
      },
      {
        tool: 'eraser',
        brush: { size: 20, hardness: 50, opacity: 90, flow: 80, spacing: 8 },
        points: path([
          [160, 40],
          [150, 200],
        ]),
      },
    ],
  },
  {
    name: 'smudges across its image and its paint',
    image: SharpPicture.Overlay,
    settings: { fit: 'original' },
    strokes: [
      {
        tool: 'paint',
        colour: '#e67e22',
        brush: { ...HARD, size: 28 },
        points: path([
          [120, 100],
          [200, 100],
        ]),
      },
      {
        tool: 'smudge',
        strength: 85,
        brush: { size: 30, hardness: 40, spacing: 8 },
        points: path([
          [150, 90],
          [210, 130],
          [260, 170],
        ]),
      },
    ],
  },
  {
    name: 'on a layer scaled, turned, moved, faded and blended',
    image: SharpPicture.Cutout,
    settings: {
      scale: 70,
      rotation: 25,
      x: 12,
      y: -6,
      opacity: 80,
      blend: 'multiply',
    },
    strokes: [
      {
        tool: 'paint',
        colour: '#9b59b6',
        brush: { ...HARD, size: 26, hardness: 80, flow: 70 },
        points: ZIGZAG,
      },
      {
        tool: 'eraser',
        brush: { ...HARD, size: 14 },
        points: path([
          [100, 150],
          [230, 90],
        ]),
      },
      {
        tool: 'smudge',
        strength: 60,
        brush: { size: 22, hardness: 60, spacing: 10 },
        points: path([
          [140, 60],
          [170, 180],
        ]),
      },
    ],
  },
  {
    name: 'stretched, so its brush is drawn wider than tall',
    image: SharpPicture.Overlay,
    settings: { fit: 'stretch', scale: 60 },
    strokes: [
      {
        tool: 'paint',
        colour: '#1abc9c',
        brush: { ...HARD, size: 20, hardness: 30 },
        points: ZIGZAG,
      },
      {
        tool: 'smudge',
        strength: 75,
        brush: { size: 24, hardness: 50, spacing: 10 },
        points: path([
          [120, 90],
          [200, 150],
        ]),
      },
    ],
  },
  {
    name: 'on an empty layer',
    settings: {},
    strokes: [
      {
        tool: 'paint',
        colour: '#c0392b',
        brush: { ...HARD, size: 34, hardness: 60 },
        points: ZIGZAG,
      },
      {
        tool: 'eraser',
        brush: { ...HARD, size: 16, flow: 50 },
        points: path([
          [90, 150],
          [260, 80],
        ]),
      },
    ],
  },
  {
    name: 'with a tiny brush at light pressure',
    image: SharpPicture.Overlay,
    settings: {},
    strokes: [
      {
        tool: 'paint',
        colour: '#000000',
        brush: { ...HARD, size: 3, spacing: 25 },
        points: path(
          [
            [80, 60],
            [240, 180],
            [100, 190],
          ],
          0.1,
          0.8,
        ),
      },
      {
        tool: 'paint',
        colour: '#ffffff',
        brush: { ...HARD, size: 1, hardness: 0 },
        points: path(
          [
            [70, 180],
            [250, 60],
          ],
          0.05,
          1,
        ),
      },
    ],
  },
  {
    name: 'cut to the canvas it was painted on',
    image: SharpPicture.Cutout,
    settings: { x: 140, y: 60, rotation: -15 },
    strokes: [
      {
        tool: 'paint',
        colour: '#8e44ad',
        brush: { ...HARD, size: 40, hardness: 70 },
        points: path([
          [40, 60],
          [200, 160],
          [260, 230],
        ]),
      },
      {
        tool: 'smudge',
        strength: 90,
        brush: { size: 30, hardness: 30, spacing: 6 },
        points: path([
          [60, 80],
          [140, 150],
          [200, 230],
        ]),
      },
    ],
  },
  {
    name: 'with more strokes than a checkpoint holds',
    image: SharpPicture.Overlay,
    settings: { opacity: 90, blend: 'screen' },
    strokes: manyStrokes(),
  },
  {
    name: 'smudged where nothing is painted',
    settings: {},
    strokes: [
      {
        tool: 'smudge',
        strength: 80,
        brush: { size: 30, hardness: 50, spacing: 10 },
        points: ZIGZAG,
      },
    ],
  },
]

/** Regions smaller than the pictures, so their edges cut through every stroke. */
const FULL_SIZE_REGION = 96
const ZOOMED_OUT_REGIONS: ReadonlyArray<{ level: number; side: number }> = [
  { level: 1, side: 64 },
  { level: 2, side: 48 },
]

/**
 * The parity check of decision 26 for painted layers (decision 4 of the
 * painting to-do): strokes drawn on the engine region by region, against the
 * server's own image engine. At full size the regions put together must pass
 * decision 16's rule; smaller, they are compared with the server's picture
 * shrunk to them, on average.
 */
describe.each(enginesUnderTest())(
  'painted layers as the server draws them, on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it.each(PAINTED_CASES)(
      '$name at full size, region by region',
      async (test) => {
        const render = renderOf(test)
        const actual = await drawRender(
          await start(),
          render,
          0,
          FULL_SIZE_REGION,
        )
        const expected = pixelsOf(await commands.sharpRender(render))
        const result = compareWithSharp(actual, expected)
        expect(
          result,
          `${result.withinShare} within, ${result.worstDifference} at worst`,
        ).toMatchObject({ sameSize: true, passes: true })
      },
    )

    it.each(
      PAINTED_CASES.flatMap((test) =>
        ZOOMED_OUT_REGIONS.map((zoom) => ({ ...test, ...zoom })),
      ),
    )('$name at level $level', async (test) => {
      const render = renderOf(test)
      const actual = await drawRender(
        await start(),
        render,
        test.level,
        test.side,
      )
      const expected = pixelsOf(
        await commands.sharpRender({
          ...render,
          preview: { width: actual.width, height: actual.height },
        }),
      )
      const result = compareZoomedOut(actual, expected)
      expect(result, `${result.averageDifference} on average`).toMatchObject({
        sameSize: true,
        passes: true,
      })
    })
  },
)
