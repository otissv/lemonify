import { z } from 'zod'

import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  PixelSourceSchema,
  TextureSizeSchema,
} from '@/features/render-engine/renderer'

export const RenderNodeKind = {
  /** A picture uploaded as it is. */
  Image: 'image',
  /** A picture drawn by one program from others. */
  Pass: 'pass',
} as const

const KeySchema = z.string().min(1)

export const ImageNodeSchema = z.object({
  kind: z.literal(RenderNodeKind.Image),
  key: KeySchema,
  source: PixelSourceSchema,
})

export const PassNodeSchema = TextureSizeSchema.extend({
  kind: z.literal(RenderNodeKind.Pass),
  key: KeySchema,
  program: z.enum(RenderProgram),
  /** The keys of the pictures it reads, in the order its program reads them. */
  inputs: z.array(KeySchema).readonly(),
  uniforms: z.array(z.number()).readonly(),
})

export const RenderNodeSchema = z.discriminatedUnion('kind', [
  ImageNodeSchema,
  PassNodeSchema,
])

/** The pictures a render may need, each by the plan key of what it shows, and the one it is for. */
export const RenderRequestSchema = z.object({
  nodes: z.array(RenderNodeSchema).readonly(),
  target: KeySchema,
})

export type ImageNode = z.infer<typeof ImageNodeSchema>
export type PassNode = z.infer<typeof PassNodeSchema>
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

/**
 * The nodes to draw for the target, each after the pictures it reads, leaving
 * out whatever is cached and what only a cached picture needed. Worked out
 * once here for both engines. A pass may read a cached picture the request
 * does not make.
 */
export function planPasses(
  request: RenderRequest,
  isCached: (key: string) => boolean,
): ReadonlyArray<RenderNode> {
  const byKey = indexNodes(request.nodes)
  if (!byKey.has(request.target)) {
    throw new RenderPlanError(
      `Nothing in the request makes "${request.target}".`,
    )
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
    if (node.kind === RenderNodeKind.Pass) {
      checkPass(node)
      for (const input of node.inputs) visit(input, key)
    }
    visiting.delete(key)
    done.add(key)
    ordered.push(node)
  }

  visit(request.target, undefined)
  return ordered
}
