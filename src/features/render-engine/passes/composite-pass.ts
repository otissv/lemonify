import type { Point } from '@/features/pipeline/layer-geometry'
import { LAYER_BLENDS } from '@/features/pipeline/layer'
import type { LayerBlend } from '@/features/pipeline/layer'
import type { DrawnPicture } from '@/features/render-engine/pictures/level-picture'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { PassNode } from '@/features/render-engine/render-graph'
import { PERCENT } from '@/lib/numbers'

export interface LayerPutOn {
  /** Where the layer's top left pixel lands on the picture; may be off it. */
  at: Point
  /** A percentage the layer's alpha is multiplied by first. */
  opacity: number
  blend: LayerBlend
}

/**
 * The pass that puts a layer on a picture as the server does (layer
 * compositor): the layer's alpha faded by its opacity and rounded, then
 * blended by libvips' composite, what hangs over the edge cut off. The
 * result is the size of the picture.
 */
export function compositePass(
  base: DrawnPicture,
  layer: DrawnPicture,
  putOn: LayerPutOn,
): PassNode {
  const uniforms = [
    putOn.at.left,
    putOn.at.top,
    putOn.opacity / PERCENT,
    LAYER_BLENDS.indexOf(putOn.blend),
  ]
  return {
    kind: RenderNodeKind.Pass,
    key: nodeKey(
      base.key,
      layer.key,
      RenderProgram.Composite,
      uniforms.join(','),
    ),
    program: RenderProgram.Composite,
    inputs: [base.key, layer.key],
    uniforms,
    width: base.width,
    height: base.height,
  }
}
