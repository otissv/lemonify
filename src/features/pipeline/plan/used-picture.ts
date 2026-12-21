import { planSteps } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'
import type { UsedItem } from '@/features/pipeline/layer-kinds'
import type {
  PlanSource,
  UsedPicture,
} from '@/features/pipeline/plan/plan-pipeline'
import { workflowLayerPipeline } from '@/features/workflows/segments'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

/** Where the items a layer uses are read from: the User's own as they are now, or a run's copy of them. */
export interface UsedSources {
  document(documentId: string): Promise<Pipeline | undefined>
  workflow(workflowId: string): Promise<WorkflowDefinition | undefined>
  image(sourceId: string): Promise<PlanSource | undefined>
}

/** The picture a document layer or workflow layer draws, or undefined when what it uses is gone. */
export async function usedPicture(
  item: UsedItem,
  sources: UsedSources,
): Promise<UsedPicture | undefined> {
  if (item.kind === 'document') {
    const pipeline = await sources.document(item.documentId)
    if (pipeline === undefined) return undefined
    return { canvas: pipeline.canvas, steps: planSteps(pipeline) }
  }
  const definition = await sources.workflow(item.workflowId)
  if (definition === undefined) return undefined
  let image: { id: string; width: number; height: number } | undefined
  if (item.sourceId !== undefined) {
    const source = await sources.image(item.sourceId)
    if (source === undefined) return undefined
    image = { id: item.sourceId, width: source.width, height: source.height }
  }
  const pipeline = workflowLayerPipeline(definition, image)
  return { canvas: pipeline.canvas, steps: planSteps(pipeline) }
}
