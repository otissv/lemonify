import {
  PlanInputCache,
  browserLookups,
} from '@/features/pipeline/plan/plan-input-cache'
import { getPlanInput, getPlanInputs } from '@/features/render/render-functions'

/**
 * What this tab holds of what planning reads, for every document it opens
 * (section 3 of the browser preview to-do). Everything in it is the
 * signed-in User's, and live updates say when part of it changed.
 */
export const planInputCache = new PlanInputCache((query) =>
  getPlanInput({ data: query }),
)

/** What the browser plans the canvas and the step thumbnails with, read from the tab's cache. */
export const planLookups = browserLookups(planInputCache)

/** Gives the tab everything planning the document reads, in one request, so it plans at once. */
export async function loadPlanInputs(documentId: string): Promise<void> {
  planInputCache.add(await getPlanInputs({ data: { documentId } }))
}
