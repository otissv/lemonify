import { ThumbnailFrom } from '@/features/documents/document-render'
import type {
  EngineThumbnail,
  EngineThumbnails,
  ServerThumbnailAsk,
  ThumbnailId,
} from '@/features/documents/document-render'
import { toolStepIds } from '@/features/overlay/tool-steps'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { layerKind } from '@/features/pipeline/layer-kinds'
import type { Pipeline } from '@/features/pipeline/pipeline'
import {
  BrowserStartKind,
  browserPlan,
} from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type { BrowserVersions } from '@/features/pipeline/plan/browser-versions'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import {
  thumbnailPictures,
  thumbnailStepIds,
} from '@/features/pipeline/step-thumbnails'
import type {
  LayerCanvas,
  ThumbnailShown,
} from '@/features/pipeline/step-thumbnails'

/** A small picture planned in the browser: who draws it, and the engine's plan of it when the engine does. */
export type PlannedThumbnail = ThumbnailId &
  (
    | { from: ThumbnailFrom.None | ThumbnailFrom.Server }
    | { from: ThumbnailFrom.Engine; plan: BrowserRenderPlan }
  )

/** The canvas of what a layer draws on its own, from what the browser plans with, as the server's planner finds it. */
export function layerCanvasOf(lookups: PlanLookups): LayerCanvas {
  return async (layer) => {
    const kind = layerKind(layer)
    const used = kind.uses(layer)
    if (used !== undefined) return (await lookups.used(used))?.canvas
    const [imageId] = kind.sourceIds(layer)
    if (imageId === undefined) return undefined
    const source = await lookups.source(imageId)
    return source === undefined
      ? undefined
      : canvasOfSize(source.width, source.height)
  }
}

/** Whether the picture is the one after a step the browser has no version of: the plan starts from the server's picture through that very step. */
function isServerOnly(shown: ThumbnailShown, plan: BrowserRenderPlan): boolean {
  const { start } = plan
  return (
    shown.before === undefined &&
    start.kind === BrowserStartKind.Server &&
    start.throughStepId === shown.stepId
  )
}

function idOf({ stepId, before }: ThumbnailShown): ThumbnailId {
  return before === undefined ? { stepId } : { stepId, before }
}

async function planned(
  shown: ThumbnailShown,
  lookups: PlanLookups,
  versions: BrowserVersions,
): Promise<PlannedThumbnail> {
  const id = idOf(shown)
  if (shown.picture === undefined) return { ...id, from: ThumbnailFrom.None }
  const plan = await browserPlan(shown.picture, lookups, versions)
  if (plan.skipped.length > 0) return { ...id, from: ThumbnailFrom.None }
  if (isServerOnly(shown, plan)) return { ...id, from: ThumbnailFrom.Server }
  return { ...id, from: ThumbnailFrom.Engine, plan }
}

/**
 * Plans every small picture of a document's steps in the browser, as the
 * server's thumbnail job picks them (decisions 12 and 36 of the browser
 * preview to-do): the picture after each step and before each step a tool
 * draws on. The engine draws each, from the blank canvas, an AI result or
 * the server's picture through the last step it cannot draw, except the
 * picture after a step with no browser version, which stays the server's.
 */
export async function planThumbnails(
  pipeline: Pipeline,
  lookups: PlanLookups,
  versions: BrowserVersions = BROWSER_VERSIONS,
): Promise<PlannedThumbnail[]> {
  const shown = await thumbnailPictures(
    pipeline,
    {
      stepIds: thumbnailStepIds(pipeline.steps),
      beforeStepIds: toolStepIds(pipeline),
    },
    layerCanvasOf(lookups),
  )
  const thumbnails: PlannedThumbnail[] = []
  for (const each of shown) {
    thumbnails.push(await planned(each, lookups, versions))
  }
  return thumbnails
}

/** Every small picture left to the server, for a pipeline the browser could not plan: the server's thumbnail job then draws them all, as it does with no engine. */
export function serverThumbnails(pipeline: Pipeline): EngineThumbnails {
  const stepIds = thumbnailStepIds(pipeline.steps)
  const beforeStepIds = toolStepIds(pipeline)
  const thumbnails: EngineThumbnail[] = []
  for (const stepId of stepIds) {
    thumbnails.push({ stepId, from: ThumbnailFrom.Server })
  }
  for (const stepId of beforeStepIds) {
    thumbnails.push({ stepId, before: true, from: ThumbnailFrom.Server })
  }
  return { ask: { stepIds, beforeStepIds, tileStepIds: [] }, thumbnails }
}

/** What the server is asked for while the engine draws the rest: the small pictures of the steps it has no browser version of, and each picture the engine's start on as tiles, once. */
export function serverAskOf(
  thumbnails: ReadonlyArray<PlannedThumbnail>,
): ServerThumbnailAsk {
  const stepIds: string[] = []
  const beforeStepIds: string[] = []
  const tileStepIds = new Set<string>()
  for (const thumbnail of thumbnails) {
    if (thumbnail.from === ThumbnailFrom.Server) {
      if (thumbnail.before === true) beforeStepIds.push(thumbnail.stepId)
      else stepIds.push(thumbnail.stepId)
    }
    if (thumbnail.from !== ThumbnailFrom.Engine) continue
    const { start } = thumbnail.plan
    if (start.kind === BrowserStartKind.Server) {
      tileStepIds.add(start.throughStepId)
    }
  }
  return { stepIds, beforeStepIds, tileStepIds: [...tileStepIds] }
}
