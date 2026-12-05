import { z } from 'zod'

import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  LayDrawSchema,
  StrokeDrawSchema,
} from '@/features/render-engine/stroke-draws'
import {
  PixelSourceSchema,
  TextureRegionSchema,
  TextureSizeSchema,
} from '@/features/render-engine/renderer'

export const RenderNodeKind = {
  /** A picture uploaded as it is, sent only when the engine does not keep it already. */
  Image: 'image',
  /** A picture drawn by one program from others. */
  Pass: 'pass',
  /** A picture put together from parts of others, as a region of an image is from its tiles. */
  Mosaic: 'mosaic',
  /** A picture with strokes drawn on it, one after another, as a painted layer's surface is drawn. */
  Strokes: 'strokes',
  /** One paint or eraser stroke laid on the strokes before it, then rounded to 8 bits, its dabs kept for its next change (decision 40). */
  Laid: 'laid',
} as const

const KeySchema = z.string().min(1)

export const ImageNodeSchema = z.object({
  kind: z.literal(RenderNodeKind.Image),
  key: KeySchema,
  /** Its pixels; absent when the sender gives them only if the engine asks (`UnsentNodesError`). */
  source: PixelSourceSchema.optional(),
})

export const PassNodeSchema = TextureSizeSchema.extend({
  kind: z.literal(RenderNodeKind.Pass),
  key: KeySchema,
  program: z.enum(RenderProgram),
  /** The keys of the pictures it reads, in the order its program reads them. */
  inputs: z.array(KeySchema).readonly(),
  uniforms: z.array(z.number()).readonly(),
})

export const MosaicPieceSchema = z.object({
  /** The key of the picture the piece is cut from. */
  input: KeySchema,
  /** The part of it cut out. */
  region: TextureRegionSchema,
  /** Where its top left pixel goes in the mosaic. */
  at: z.object({
    left: z.number().int().nonnegative(),
    top: z.number().int().nonnegative(),
  }),
})

export const MosaicNodeSchema = TextureSizeSchema.extend({
  kind: z.literal(RenderNodeKind.Mosaic),
  key: KeySchema,
  /** Pieces that cover the mosaic exactly once. */
  pieces: z.array(MosaicPieceSchema).min(1).readonly(),
})

export const StrokesNodeSchema = TextureSizeSchema.extend({
  kind: z.literal(RenderNodeKind.Strokes),
  key: KeySchema,
  /** The key of the picture the strokes are drawn on, which is this one's size. */
  input: KeySchema,
  /** The strokes, in order; absent when the sender gives them only if the engine asks (`UnsentNodesError`), since it keeps what they drew. */
  draws: z.array(StrokeDrawSchema).min(1).readonly().optional(),
  /** Leaves the picture in float colour, unrounded, for a `Laid` stroke to finish; paint and eraser strokes only. */
  unrounded: z.literal(true).optional(),
})

export const LaidNodeSchema = TextureSizeSchema.extend({
  kind: z.literal(RenderNodeKind.Laid),
  key: KeySchema,
  /** The key of the picture it is laid on, this one's size: an unrounded `Strokes` node, or an 8-bit picture. */
  input: KeySchema,
  /** Names the stroke at this place and scale across its changes; a change whose dabs start with the ones kept for it draws only the rest. */
  series: KeySchema,
  /** The stroke; absent when the sender gives it only if the engine asks (`UnsentNodesError`), since it keeps what it drew. */
  draw: LayDrawSchema.optional(),
  /** How many of the stroke's first settled dabs were left out of `draw`, since the engine keeps those of the series' last change it drew (decision 43); an engine that does not keep as many asks for the stroke whole. */
  heldDabs: z.number().int().positive().optional(),
})

export const RenderNodeSchema = z.discriminatedUnion('kind', [
  ImageNodeSchema,
  PassNodeSchema,
  MosaicNodeSchema,
  StrokesNodeSchema,
  LaidNodeSchema,
])

/** The pictures a render may need, each by the plan key of what it shows, and the ones it is for, such as the tiles on screen. */
export const RenderRequestSchema = z.object({
  nodes: z.array(RenderNodeSchema).readonly(),
  targets: z.array(KeySchema).min(1).readonly(),
})

export type ImageNode = z.infer<typeof ImageNodeSchema>
export type PassNode = z.infer<typeof PassNodeSchema>
export type MosaicPiece = z.infer<typeof MosaicPieceSchema>
export type MosaicNode = z.infer<typeof MosaicNodeSchema>
export type StrokesNode = z.infer<typeof StrokesNodeSchema>
export type LaidNode = z.infer<typeof LaidNodeSchema>
export type RenderNode = z.infer<typeof RenderNodeSchema>
export type RenderRequest = z.infer<typeof RenderRequestSchema>

function indexNodes(nodes: ReadonlyArray<RenderNode>): Map<string, RenderNode> {
  const byKey = new Map<string, RenderNode>()
  for (const node of nodes) {
    if (byKey.has(node.key))
      throw new RenderPlanError(`Two nodes make "${node.key}".`)
    byKey.set(node.key, node)
  }
  return byKey
}

function checkPass(node: PassNode): void {
  const layout = PROGRAM_LAYOUTS[node.program]
  if (node.inputs.length !== layout.inputs) {
    throw new RenderPlanError(
      `"${node.key}" gives ${node.program} ${node.inputs.length} inputs; it reads ${layout.inputs}.`,
    )
  }
  if (node.uniforms.length !== layout.uniforms) {
    throw new RenderPlanError(
      `"${node.key}" gives ${node.program} ${node.uniforms.length} uniforms; it takes ${layout.uniforms}.`,
    )
  }
  if (!node.uniforms.every(Number.isFinite)) {
    throw new RenderPlanError(
      `"${node.key}" has a uniform that is not a finite number.`,
    )
  }
}

function overlaps(a: MosaicPiece, b: MosaicPiece): boolean {
  return (
    a.at.left < b.at.left + b.region.width &&
    b.at.left < a.at.left + a.region.width &&
    a.at.top < b.at.top + b.region.height &&
    b.at.top < a.at.top + a.region.height
  )
}

/** Refuses a mosaic whose pieces reach past it, overlap, or leave a gap: a texture taken from the pool holds what it held before, so every pixel must be covered. */
function checkMosaic(node: MosaicNode): void {
  let covered = 0
  for (const [index, piece] of node.pieces.entries()) {
    const inside =
      piece.at.left + piece.region.width <= node.width &&
      piece.at.top + piece.region.height <= node.height
    if (!inside) {
      throw new RenderPlanError(`A piece of "${node.key}" reaches past it.`)
    }
    for (const other of node.pieces.slice(index + 1)) {
      if (overlaps(piece, other)) {
        throw new RenderPlanError(`Two pieces of "${node.key}" overlap.`)
      }
    }
    covered += piece.region.width * piece.region.height
  }
  if (covered !== node.width * node.height) {
    throw new RenderPlanError(`The pieces of "${node.key}" leave a gap.`)
  }
}

/** The keys of the pictures a node reads. */
export function readsOf(node: RenderNode): ReadonlyArray<string> {
  switch (node.kind) {
    case RenderNodeKind.Image:
      return []
    case RenderNodeKind.Pass:
      return node.inputs
    case RenderNodeKind.Mosaic:
      return node.pieces.map((piece) => piece.input)
    case RenderNodeKind.Strokes:
    case RenderNodeKind.Laid:
      return [node.input]
  }
}

/**
 * The nodes to draw for the targets, each after the pictures it reads, each
 * once, leaving out whatever is cached and what only a cached picture
 * needed. Worked out once here for both engines. A pass may read a cached
 * picture the request does not make.
 */
export function planPasses(
  request: RenderRequest,
  isCached: (key: string) => boolean,
): ReadonlyArray<RenderNode> {
  const byKey = indexNodes(request.nodes)
  for (const target of request.targets) {
    if (!byKey.has(target)) {
      throw new RenderPlanError(`Nothing in the request makes "${target}".`)
    }
  }
  const ordered: RenderNode[] = []
  const done = new Set<string>()
  const visiting = new Set<string>()

  function visit(key: string, reader: string | undefined): void {
    if (done.has(key) || isCached(key)) return
    if (visiting.has(key))
      throw new RenderPlanError(`"${key}" depends on itself.`)
    const node = byKey.get(key)
    if (node === undefined) {
      throw new RenderPlanError(
        `"${reader}" reads "${key}", which nothing in the request makes.`,
      )
    }
    visiting.add(key)
    if (node.kind === RenderNodeKind.Pass) checkPass(node)
    if (node.kind === RenderNodeKind.Mosaic) checkMosaic(node)
    for (const input of readsOf(node)) visit(input, key)
    visiting.delete(key)
    done.add(key)
    ordered.push(node)
  }

  for (const target of request.targets) visit(target, undefined)
  return ordered
}
