import type { Lut } from '@/features/luts/lut'
import { exportedSize, LutExportSchema } from '@/features/luts/lut-export'
import type { ExportedLut, LeftOutStep } from '@/features/luts/lut-export'
import type { RecipeStep } from '@/features/luts/recipe'
import { lutExportSteps } from '@/features/pipeline/lut-export-steps'
import { planSteps } from '@/features/pipeline/pipeline'
import type { LeafStep } from '@/features/pipeline/pipeline'
import { pipelineStepLabel } from '@/features/pipeline/step-problems'

import type { DocumentDao, DocumentRecord } from '../dao/document-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import type { DocumentPlanner } from '../render/document-planner.ts'
import { bakeRecipe } from '../tools/recipe-baker.ts'
import { readRecipeStep } from '../tools/recipe-reader.ts'
import { checkedInput } from './checked-input.ts'
import { toLutSummary } from './lut-service.ts'
import type { LutService } from './lut-service.ts'

const MISSING_DOCUMENT = 'That image does not exist.'
const BAD_OPTIONS =
  'A LUT is exported on a grid of 17, 33 or 65, as cube or Hald.'

const NOT_HELD = 'A LUT cannot hold it with these options.'

export type LutExportServiceDependencies = {
  documents: DocumentDao
  planner: Pick<DocumentPlanner, 'plan'>
  luts: LutService
}

type Baked = { lut: Lut; leftOut: LeftOutStep[] }

/**
 * Bakes a document's colour steps into a LUT kept in the library (LUT
 * decisions 1 to 4): every colour of the grid goes through the steps in
 * floating point (LUT lab decision 11).
 */
export class LutExportService {
  readonly #deps: LutExportServiceDependencies

  constructor(deps: LutExportServiceDependencies) {
    this.#deps = deps
  }

  /** `input` is what the person asks for, still to be checked. */
  async export(
    actor: Actor,
    documentId: string,
    input: unknown,
  ): Promise<ExportedLut> {
    const options = checkedInput(LutExportSchema, input, BAD_OPTIONS)
    const document = requireOwned(
      actor,
      await this.#deps.documents.findById(documentId),
      MISSING_DOCUMENT,
    )
    const baked = await this.#bake(document, exportedSize(options))
    const { lut } = await this.#deps.luts.add(actor, baked.lut, document.name)
    return { lut: toLutSummary(lut), leftOut: baked.leftOut }
  }

  /** The LUT the document's colour steps make on a grid of `size`, and the steps left out. */
  async #bake(document: DocumentRecord, size: number): Promise<Baked> {
    const { steps, leftOut } = lutExportSteps(document.pipeline)
    const plan = await this.#deps.planner.plan(document, {
      steps: planSteps({ steps }),
    })
    const leaveOut = (stepId: string, reason: string): void => {
      leftOut.push({ stepId, name: nameOf(steps, stepId), reason })
    }
    for (const { stepId, message } of plan.skipped) leaveOut(stepId, message)
    const recipe: RecipeStep[] = []
    for (const [index, planned] of plan.steps.entries()) {
      const step = await readRecipeStep(planned)
      if (step === undefined) leaveOut(plan.stepIds[index] ?? '', NOT_HELD)
      else recipe.push(step)
    }
    return { lut: await bakeRecipe(size, recipe), leftOut }
  }
}

function nameOf(steps: ReadonlyArray<LeafStep>, stepId: string): string {
  const step = steps.find(({ id }) => id === stepId)
  if (step === undefined) return stepId
  return step.name ?? pipelineStepLabel(step)
}
