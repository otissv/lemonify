import { nodeKey } from '@/features/render-engine/passes/node-key'
import { checkArea } from '@/features/render-engine/pictures/level-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { clearRegion } from '@/features/render-engine/pictures/fill-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import { stretchedLike } from '@/features/render-engine/pictures/resized-picture'
import { RenderNodeKind } from '@/features/render-engine/render-graph'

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
 * in between. When the steps change the size, the two pictures before
 * them are stretched to the size of `after`, as the server stretches them.
 */
export function clippedPicture(
  withBase: LevelPicture,
  after: LevelPicture,
  baseAlone: LevelPicture,
): LevelPicture {
  const was = stretchedLike(withBase, after)
  const alone = stretchedLike(baseAlone, after)
  return {
    size: after.size,
    drawn: after.drawn,
    region(area) {
      checkArea(after.drawn, area)
      const before = was.region(area)
      const now = after.region(area)
      const shown = alone.region(area)
      const key = nodeKey(
        RenderProgram.ClipMix,
        before.drawn.key,
        now.drawn.key,
        shown.drawn.key,
      )
      return {
        nodes: [
          ...before.nodes,
          ...now.nodes,
          ...shown.nodes,
          {
            kind: RenderNodeKind.Pass,
            key,
            program: RenderProgram.ClipMix,
            inputs: [before.drawn.key, now.drawn.key, shown.drawn.key],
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
