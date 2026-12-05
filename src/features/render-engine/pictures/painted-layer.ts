import { layerFrame } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'
import { intersectBoxes, uniteBoxes } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import type { LayerSettings } from '@/features/pipeline/layer'
import type { Size } from '@/features/pipeline/layer-geometry'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import {
  StrokeReach,
  SurfaceGrowth,
} from '@/features/render-engine/browser-version'
import type { StrokeVersion } from '@/features/render-engine/browser-version'
import { nodeKey, numbersKey } from '@/features/render-engine/passes/node-key'
import {
  clearRegion,
  SEE_THROUGH,
} from '@/features/render-engine/pictures/fill-picture'
import {
  areaName,
  checkArea,
  levelScale,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  DrawnRegion,
  LeveledPicture,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import {
  layerOn,
  sizeAtScale,
  sourceLevel,
  turnedFinely,
} from '@/features/render-engine/pictures/placed-layer'
import { resizedPicture } from '@/features/render-engine/pictures/resized-picture'
import { rotatedPicture } from '@/features/render-engine/pictures/rotated-picture'
import { ColourEncoding } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { MosaicPiece } from '@/features/render-engine/render-graph'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
import type { LayDraw, StrokeDraw } from '@/features/render-engine/stroke-draws'
import {
  dabsLine,
  dabsName,
} from '@/features/render-engine/versions/placed-dabs'
import { isWholeTurn, turnPoint } from '@/lib/angle'

/** A stroke of the painting, with the version the engines draw its tool with. */
export interface PaintedStroke extends PaintStroke {
  version: StrokeVersion
}

/** Strokes drawn together on any region: a run of strokes that each read only the pixel they change, within one checkpoint group. */
interface LocalStage {
  reach: typeof StrokeReach.Local
  strokes: ReadonlyArray<PaintedStroke>
  surface: Box
}

/** A stroke drawn over the whole part of the painting it works on, which later regions take their part of. */
interface AlongStage {
  reach: Exclude<StrokeReach, typeof StrokeReach.Local>
  stroke: PaintedStroke
  surface: Box
  work: Box
}

type Stage = LocalStage | AlongStage

/** A stroke of a run as the engines lay it on a region. */
interface LaidStroke {
  stroke: PaintStroke
  draw: LayDraw
}

/** The painting's stages, and how far it reaches once every stroke is drawn: the image's box, grown by the strokes as the server grows its raster. */
interface Stages {
  stages: Stage[]
  surface: Box | undefined
}

function grownBy(
  painted: PaintedStroke,
  scale: PaintScale,
  surface: Box | undefined,
): { surface: Box | undefined; acts: boolean } {
  const { version, stroke } = painted
  if (version.growth === SurfaceGrowth.Never) return { surface, acts: true }
  const box = version.box(stroke, scale)
  if (box === undefined) return { surface, acts: false }
  if (version.growth === SurfaceGrowth.Always) {
    return { surface: uniteBoxes(surface, box), acts: true }
  }
  if (surface === undefined) return { surface, acts: false }
  if (version.growth === SurfaceGrowth.WhereItCopiesFrom) {
    const source = version.source(stroke, scale)
    if (source !== undefined && intersectBoxes(source, surface) !== undefined) {
      return { surface: uniteBoxes(surface, box), acts: true }
    }
    return { surface, acts: intersectBoxes(box, surface) !== undefined }
  }
  if (intersectBoxes(box, surface) === undefined) {
    return { surface, acts: false }
  }
  return { surface: uniteBoxes(surface, box), acts: true }
}

/** Splits the strokes into stages as the server draws them (`paint-renderer.ts`): groups of `CHECKPOINT_EVERY`, within which runs of strokes are drawn together and every smudge on its own. */
function stagesOf(
  painting: ReadonlyArray<PaintedStroke>,
  scale: PaintScale,
  image: Box | undefined,
): Stages {
  const stages: Stage[] = []
  let surface = image
  let run: PaintedStroke[] = []
  const flush = (): void => {
    if (run.length > 0 && surface !== undefined) {
      stages.push({ reach: StrokeReach.Local, strokes: run, surface })
    }
    run = []
  }
  for (const [index, painted] of painting.entries()) {
    if (index % CHECKPOINT_EVERY === 0) flush()
    const grown = grownBy(painted, scale, surface)
    surface = grown.surface
    if (!grown.acts || surface === undefined) continue
    if (painted.version.reach === StrokeReach.Local) {
      run.push(painted)
      continue
    }
    flush()
    const work = painted.version.workArea(painted.stroke, scale, surface)
    if (work !== undefined) {
      stages.push({
        reach: painted.version.reach,
        stroke: painted,
        surface,
        work,
      })
    }
  }
  flush()
  return { stages, surface }
}

/** Names what a stroke lays on a region: its dabs there and how they are put on. The same name is the same paint on the same pixels. */
function drawName(draw: LayDraw): string {
  return nodeKey(
    draw.erase ? 'erase' : 'paint',
    draw.colour.join(','),
    String(draw.hardness),
    String(draw.flow),
    String(draw.opacity),
    draw.clip.join(','),
    dabsName(draw.dabs),
    draw.rest === undefined ? '' : numbersKey(draw.rest),
  )
}

function boxOf(area: Area): Box {
  return {
    left: area.left,
    top: area.top,
    right: area.left + area.width,
    bottom: area.top + area.height,
  }
}

function areaOf(box: Box): Area {
  return {
    left: box.left,
    top: box.top,
    width: box.right - box.left,
    height: box.bottom - box.top,
  }
}

function sameBox(a: Box, b: Box): boolean {
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom
  )
}

/** The parts of `box` outside `hole`, which lies inside it: the bands above and below, then the sides. */
function around(box: Box, hole: Box): Box[] {
  const parts: Box[] = [
    { ...box, bottom: hole.top },
    { ...box, top: hole.bottom },
    { left: box.left, top: hole.top, right: hole.left, bottom: hole.bottom },
    { left: hole.right, top: hole.top, right: box.right, bottom: hole.bottom },
  ]
  return parts.filter(
    (part) => part.right > part.left && part.bottom > part.top,
  )
}

/** A region made of `under`, which covers all of `box`, with `patch`, which covers `patchBox` inside it, in its place there. */
function patched(
  box: Box,
  under: DrawnRegion,
  patch: DrawnRegion,
  patchBox: Box,
): DrawnRegion {
  const piece = (input: string, part: Box, from: Box): MosaicPiece => ({
    input,
    region: areaOf({
      left: part.left - from.left,
      top: part.top - from.top,
      right: part.right - from.left,
      bottom: part.bottom - from.top,
    }),
    at: { left: part.left - box.left, top: part.top - box.top },
  })
  const pieces = [
    ...around(box, patchBox).map((part) => piece(under.drawn.key, part, box)),
    piece(patch.drawn.key, patchBox, patchBox),
  ]
  const key = nodeKey(
    RenderNodeKind.Mosaic,
    under.drawn.key,
    patch.drawn.key,
    areaName(areaOf(box)),
    areaName(areaOf(patchBox)),
  )
  const { width, height } = areaOf(box)
  return {
    nodes: [
      ...under.nodes,
      ...patch.nodes,
      { kind: RenderNodeKind.Mosaic, key, width, height, pieces },
    ],
    drawn: { key, width, height },
  }
}

/** Part of a region: `part`, inside `box`, which `region` covers. */
function cropped(box: Box, region: DrawnRegion, part: Box): DrawnRegion {
  if (sameBox(box, part)) return region
  const { width, height } = areaOf(part)
  const key = nodeKey(
    RenderNodeKind.Mosaic,
    region.drawn.key,
    areaName(
      areaOf({
        left: part.left - box.left,
        top: part.top - box.top,
        right: part.right - box.left,
        bottom: part.bottom - box.top,
      }),
    ),
  )
  return {
    nodes: [
      ...region.nodes,
      {
        kind: RenderNodeKind.Mosaic,
        key,
        width,
        height,
        pieces: [
          {
            input: region.drawn.key,
            region: {
              left: part.left - box.left,
              top: part.top - box.top,
              width,
              height,
            },
            at: { left: 0, top: 0 },
          },
        ],
      },
    ],
    drawn: { key, width, height },
  }
}

/** The painting at one level: its image and strokes, region by region, in the painting's own pixels at that level's scale. */
class PaintingDrawing {
  readonly #regions = new Map<string, DrawnRegion>()

  constructor(
    private readonly stages: ReadonlyArray<Stage>,
    private readonly scale: PaintScale,
    private readonly base: (box: Box) => DrawnRegion,
  ) {}

  /** The painting after its first `count` stages over `box`. */
  after(count: number, box: Box): DrawnRegion {
    const name = `${count}:${areaName(areaOf(box))}`
    const known = this.#regions.get(name)
    if (known !== undefined) return known
    const stage = this.stages[count - 1]
    const drawn =
      stage === undefined
        ? this.base(box)
        : stage.reach === StrokeReach.Local
          ? this.#laid(count, stage, box)
          : this.#carried(count, stage, box)
    this.#regions.set(name, drawn)
    return drawn
  }

  #strokes(
    under: DrawnRegion,
    box: Box,
    last: PaintStroke,
    draws: ReadonlyArray<StrokeDraw>,
    surface: Box,
  ): DrawnRegion {
    const { width, height } = under.drawn
    const key = nodeKey(
      under.drawn.key,
      RenderNodeKind.Strokes,
      last.digest,
      this.#scaleName(),
      areaName(areaOf(box)),
      areaName(areaOf(surface)),
    )
    return {
      nodes: [
        ...under.nodes,
        {
          kind: RenderNodeKind.Strokes,
          key,
          input: under.drawn.key,
          width,
          height,
          draws,
        },
      ],
      drawn: { key, width, height },
    }
  }

  /**
   * The strokes before a run's last, each laid on what the one before it
   * left and left unrounded, a node each, for the last to be laid on. What
   * the strokes up to any one of them left is named by them alone, so it is
   * kept when a stroke is added after it: the next stroke lays only the one
   * before it, not every stroke of its group again, which stalled the start
   * of a stroke for longer the more strokes its group had.
   */
  #unrounded(
    under: DrawnRegion,
    box: Box,
    before: ReadonlyArray<LaidStroke>,
    surface: Box,
  ): DrawnRegion {
    const { width, height } = under.drawn
    const place = [
      this.#scaleName(),
      areaName(areaOf(box)),
      areaName(areaOf(surface)),
    ]
    const nodes = [...under.nodes]
    let held = under.drawn.key
    for (const { stroke, draw } of before) {
      const key = nodeKey(
        held,
        RenderNodeKind.Strokes,
        'unrounded',
        stroke.digest,
        ...place,
      )
      nodes.push({
        kind: RenderNodeKind.Strokes,
        key,
        input: held,
        width,
        height,
        unrounded: true,
        draws: [draw],
      })
      held = key
    }
    return { nodes, drawn: { key: held, width, height } }
  }

  /**
   * The last stroke of a run laid on the ones before it and rounded, in a
   * series named by the stroke, the place and the scale, so each change of
   * a stroke being drawn draws only its new dabs. The region is named by
   * what the stroke draws in it, not by the whole stroke: a stroke being
   * drawn changes at every move of the pen, but only the regions under the
   * pen get new dabs, so the others keep their name and the picture the
   * engine has of them. Naming them by the stroke had every region a long
   * stroke had crossed laid and sent again at each move, twelve of them
   * late in a stroke down the picture.
   */
  #laidLast(
    held: DrawnRegion,
    box: Box,
    last: LaidStroke,
    surface: Box,
  ): DrawnRegion {
    const { width, height } = held.drawn
    const place = [this.#scaleName(), areaName(areaOf(box))]
    const key = nodeKey(
      held.drawn.key,
      RenderNodeKind.Laid,
      drawName(last.draw),
      ...place,
      areaName(areaOf(surface)),
    )
    return {
      nodes: [
        ...held.nodes,
        {
          kind: RenderNodeKind.Laid,
          key,
          input: held.drawn.key,
          width,
          height,
          series: nodeKey(
            RenderNodeKind.Laid,
            last.stroke.stroke.id,
            dabsLine(last.draw.dabs),
            ...place,
          ),
          draw: last.draw,
        },
      ],
      drawn: { key, width, height },
    }
  }

  #scaleName(): string {
    return `${this.scale.x}x${this.scale.y}`
  }

  /**
   * The strokes of a run that paint inside `box`, on the painting before
   * them: all but the last left unrounded, each on the one before it, which
   * stay the same while the last changes, and the last laid on them
   * (decision 40). The
   * region is named by the last of them, not the last of the run, so a
   * stroke that paints elsewhere leaves the region's name, and what the
   * engine kept of it, as they were: while a stroke is drawn, only the
   * regions it reaches are drawn again. The run's surface is in the name,
   * since every stroke of the run is drawn within it.
   */
  #laid(count: number, stage: LocalStage, box: Box): DrawnRegion {
    const under = this.after(count - 1, box)
    const laid: LaidStroke[] = []
    for (const { stroke, version, digest } of stage.strokes) {
      const draw = version.draw(stroke, {
        scale: this.scale,
        area: box,
        surface: stage.surface,
      })
      if (draw === undefined) continue
      if (draw.kind !== StrokeDrawKind.Lay) {
        throw new RenderPlanError('A stroke drawn in a run is not laid.')
      }
      laid.push({ stroke: { stroke, digest }, draw })
    }
    const last = laid.at(-1)
    if (last === undefined) return under
    const held = this.#unrounded(under, box, laid.slice(0, -1), stage.surface)
    return this.#laidLast(held, box, last, stage.surface)
  }

  #carried(count: number, stage: AlongStage, box: Box): DrawnRegion {
    const over = intersectBoxes(box, stage.work)
    if (over === undefined) return this.after(count - 1, box)
    const worked = this.after(count - 1, stage.work)
    const draw = stage.stroke.version.draw(stage.stroke.stroke, {
      scale: this.scale,
      area: stage.work,
      surface: stage.surface,
    })
    const smudged =
      draw === undefined
        ? worked
        : this.#strokes(worked, stage.work, stage.stroke, [draw], stage.surface)
    const part = cropped(stage.work, smudged, over)
    if (sameBox(over, box)) return part
    return patched(box, this.after(count - 1, box), part, over)
  }
}

/** Where a point given from the painting's middle lands once it is turned as Sharp turns it, from the turned picture's top left corner. */
function turnedPoint(
  fromMiddle: { x: number; y: number },
  rotation: number,
  turned: Size,
): { x: number; y: number } {
  const moved = isWholeTurn(rotation)
    ? fromMiddle
    : turnPoint(fromMiddle, rotation)
  return { x: turned.width / 2 + moved.x, y: turned.height / 2 + moved.y }
}

/** Where the layer's image sits in the painting at the scale it is drawn at, on whole pixels, as the server's `imageBox` places it. */
function imageBox(frame: LayerFrame, scale: PaintScale, drawn: Size): Box {
  const left = Math.round(frame.centre.x * scale.x - drawn.width / 2)
  const top = Math.round(frame.centre.y * scale.y - drawn.height / 2)
  return { left, top, right: left + drawn.width, bottom: top + drawn.height }
}

/** The image sized to its box as the painting's base, transparent around it, in the painting's pixels. */
function baseOf(
  image: LevelPicture | undefined,
  box: Box,
): (area: Box) => DrawnRegion {
  return (area) => {
    const { width, height } = areaOf(area)
    const over = image === undefined ? undefined : intersectBoxes(area, box)
    if (image === undefined || over === undefined) {
      return clearRegion({ width, height })
    }
    const part = image.region(
      areaOf({
        left: over.left - box.left,
        top: over.top - box.top,
        right: over.right - box.left,
        bottom: over.bottom - box.top,
      }),
    )
    if (sameBox(over, area)) return part
    return patched(area, clearRegion({ width, height }), part, over)
  }
}

/** A painting at one level, turned as Sharp turns it, and where the middle of its image lands from the turned picture's top left corner. */
interface TurnedPainting {
  turned: LevelPicture
  imageMiddle: { x: number; y: number }
}

/** The painting drawn at a level and turned, or undefined when it draws nothing. */
function turnedPainting(
  canvas: LevelPicture,
  image: LeveledPicture | undefined,
  painting: ReadonlyArray<PaintedStroke>,
  settings: LayerSettings,
  level: number,
): TurnedPainting | undefined {
  const frame = layerFrame(canvas.size, image?.size, settings)
  const shrink = levelScale(level)
  const scale = { x: frame.scale.x * shrink, y: frame.scale.y * shrink }
  const drawnImage = sizeAtScale(frame.drawn, shrink)
  const box = imageBox(frame, scale, drawnImage)
  const { stages, surface } = stagesOf(
    painting,
    scale,
    image === undefined ? undefined : box,
  )
  if (surface === undefined) return undefined
  const sized =
    image === undefined
      ? undefined
      : resizedPicture(
          image.at(sourceLevel(image.size, drawnImage, level)),
          drawnImage,
          ColourEncoding.Straight,
        )
  const drawing = new PaintingDrawing(stages, scale, baseOf(sized, box))
  const drawn = areaOf(surface)
  const flat: LevelPicture = {
    size: canvas.size,
    drawn: { width: drawn.width, height: drawn.height },
    region(area) {
      checkArea(this.drawn, area)
      return drawing.after(
        stages.length,
        boxOf({
          ...area,
          left: area.left + surface.left,
          top: area.top + surface.top,
        }),
      )
    },
  }
  const turned = rotatedPicture(
    flat,
    settings.rotation,
    ColourEncoding.Straight,
    SEE_THROUGH,
  )
  const middle = {
    x: box.left - surface.left + drawnImage.width / 2 - drawn.width / 2,
    y: box.top - surface.top + drawnImage.height / 2 - drawn.height / 2,
  }
  return {
    turned,
    imageMiddle: turnedPoint(middle, settings.rotation, turned.drawn),
  }
}

/**
 * A painted image layer drawn by the engines as the server draws one
 * (`painted-layer.ts`, decisions 11 and 13 of the painting to-do): its image
 * sized to its box as the base, its strokes acting on it in order, each by
 * its tool's version, at the layer's scale at the level, turned and put on
 * the canvas so the image lands where an unpainted layer's would. A turned
 * painting smaller than full size is turned one level finer and shrunk
 * (`turnedFinely`). The canvas itself when the painting draws nothing.
 */
export function paintedLayer(
  canvas: LevelPicture,
  image: LeveledPicture | undefined,
  painting: ReadonlyArray<PaintedStroke>,
  settings: LayerSettings,
  level: number,
): LevelPicture {
  const direct = turnedPainting(canvas, image, painting, settings, level)
  if (direct === undefined) return canvas
  const placed = turnedFinely(settings.rotation, level, (at) => {
    if (at === level) return direct.turned
    const finer = turnedPainting(canvas, image, painting, settings, at)
    if (finer === undefined) {
      throw new RenderPlanError('A painting drew nothing at a finer level.')
    }
    return finer.turned
  })
  const frame = layerFrame(canvas.size, image?.size, settings)
  const shrink = levelScale(level)
  return layerOn(
    canvas,
    placed,
    {
      left: Math.round(frame.placedCentre.x * shrink - direct.imageMiddle.x),
      top: Math.round(frame.placedCentre.y * shrink - direct.imageMiddle.y),
    },
    settings,
  )
}
