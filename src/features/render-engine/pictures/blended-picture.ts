import type { StepBlend } from '@/features/pipeline/step-blend'
import { compositePass } from '@/features/render-engine/passes/composite-pass'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'

const AT_THE_CORNER = { left: 0, top: 0 } as const

/**
 * A step's result blended over the picture as it was before the step, as
 * the server blends a step (`blendPictures`): the result faded by the
 * blend's opacity and composited with its mode, corner to corner. Both are
 * the same size, since only steps that keep the size have a blend.
 */
export function blendedPicture(
  before: LevelPicture,
  after: LevelPicture,
  blend: StepBlend,
): LevelPicture {
  return {
    size: before.size,
    drawn: before.drawn,
    region(area) {
      const base = before.region(area)
      const layer = after.region(area)
      const pass = compositePass(base.drawn, layer.drawn, {
        at: AT_THE_CORNER,
        opacity: blend.opacity,
        blend: blend.mode,
      })
      return {
        nodes: [...base.nodes, ...layer.nodes, pass],
        drawn: { key: pass.key, width: pass.width, height: pass.height },
      }
    },
  }
}
