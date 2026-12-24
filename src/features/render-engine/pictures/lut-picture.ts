import type { Lut } from '@/features/luts/lut'
import { LutInput } from '@/features/luts/lut-lookup'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import { kernelPixels } from '@/features/render-engine/pictures/filter-kernels'
import { areaName } from '@/features/render-engine/pictures/level-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { ImageNode } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'

/** A LUT as a step draws with it: where it was read from names its table. */
export interface DrawnLut {
  lut: Lut
  path: string
  input: LutInput
}

type LutProgram = typeof RenderProgram.Lut | typeof RenderProgram.RecipeLut

/** The LUT's values as a picture the shader reads: one a pixel, each the bytes of its 32-bit float, so none is rounded. */
function tableNode({ lut, path }: DrawnLut): ImageNode {
  const width = Math.ceil(Math.sqrt(lut.values.length))
  const height = Math.ceil(lut.values.length / width)
  return {
    kind: RenderNodeKind.Image,
    key: nodeKey('lut', path),
    source: {
      kind: PixelSourceKind.Pixels,
      pixels: kernelPixels(lut.values, width, height),
    },
  }
}

/**
 * A picture with each colour looked up in a LUT (`RenderProgram.Lut`), as
 * `applyLut` looks it up on the server: each region from the same region of
 * the picture, at whatever level it is drawn at. `program` draws it in 8
 * bits, or in floats for a recipe.
 */
export function lutPicture(
  input: LevelPicture,
  drawn: DrawnLut,
  program: LutProgram = RenderProgram.Lut,
): LevelPicture {
  const { lut } = drawn
  const uniforms = [
    lut.dimension,
    lut.size,
    drawn.input === LutInput.Linear ? 1 : 0,
    ...lut.domainMin,
    ...lut.domainMax,
  ]
  const table = tableNode(drawn)
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      const from = input.region(area)
      const key = nodeKey(
        from.drawn.key,
        table.key,
        program,
        uniforms.join(','),
        areaName(area),
      )
      return {
        nodes: [
          ...from.nodes,
          table,
          {
            kind: RenderNodeKind.Pass,
            key,
            program,
            inputs: [from.drawn.key, table.key],
            uniforms,
            width: area.width,
            height: area.height,
          },
        ],
        drawn: { key, width: area.width, height: area.height },
      }
    },
  }
}
