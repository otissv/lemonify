import path from 'node:path'

import type { PipelinePlan } from '@/features/pipeline/plan/plan-pipeline'

import { EngineTargetKind } from '../tools/image-engine.ts'
import type { ImageEngine } from '../tools/image-engine.ts'

/**
 * The picture an AI step runs on: the step's own plan drawn as every render
 * draws it, or the image itself when nothing comes before the step. Shared by
 * the GPU worker and the browser's run (AI tools decision 38), so both work on
 * the same picture.
 */
export async function aiStepInput(
  engine: ImageEngine,
  own: PipelinePlan,
  directory: string,
  name: string,
): Promise<string> {
  if (own.base.kind === 'file' && own.steps.length === 0) return own.base.path
  const output = path.join(directory, name)
  await engine.render({
    input: own.base,
    steps: own.steps,
    target: { kind: EngineTargetKind.Intermediate },
    output,
  })
  return output
}
