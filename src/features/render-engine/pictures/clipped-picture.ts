import { nodeKey } from '@/features/render-engine/passes/node-key'
import { checkArea } from '@/features/render-engine/pictures/level-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { clearRegion } from '@/features/render-engine/pictures/fill-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'

function sameSize(one: LevelPicture, other: LevelPicture): boolean {
  return (
    one.drawn.width === other.drawn.width &&
    one.drawn.height === other.drawn.height
  )
}

/** A clear picture the size of `like`, which a base is drawn alone on. */
export function clearPictureLike(like: LevelPicture): LevelPicture {
  return {
    size: like.size,
    drawn: like.drawn,
    region(area) {
      checkArea(like.drawn, area)
      return clearRegion(area)
    },
  }
}

/**
 * Steps clipped to a base, as the server mixes them (`clippedResult` in
 * `step-mask.ts`, masks decision 14): `withBase` where `baseAlone` is
 * clear, `after` where it is opaque, mixed by its alpha with `ClipMix`
 * in between. The three must be the same size: a clip whose steps change
 * the size is drawn by the server, which stretches the pictures before.
 */
export function clippedPicture(
  withBase: LevelPicture,
  after: LevelPicture,
  baseAlone: LevelPicture,
): LevelPicture {
  if (!sameSize(withBase, after) || !sameSize(withBase, baseAlone)) {
    throw new RenderPlanError(
      'Steps clipped to a base in the browser must keep the size of the picture.',
    )
  }
  return {
    size: after.size,
    drawn: after.drawn,
    region(area) {
      checkArea(after.drawn, area)
      const was = withBase.region(area)
      const now = after.region(area)
      const alone = baseAlone.region(area)
      const key = nodeKey(
        RenderProgram.ClipMix,
        was.drawn.key,
        now.drawn.key,
        alone.drawn.key,
      )
      return {
        nodes: [
          ...was.nodes,
          ...now.nodes,
          ...alone.nodes,
          {
            kind: RenderNodeKind.Pass,
            key,
            program: RenderProgram.ClipMix,
            inputs: [was.drawn.key, now.drawn.key, alone.drawn.key],
            uniforms: [],
            width: area.width,
            height: area.height,
          },
        ],
        drawn: { key, width: area.width, height: area.height },
      }
    },
  }
}
