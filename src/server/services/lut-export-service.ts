import { readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

import { bakeGrid, bakedLut } from '@/features/luts/lut-bake'
import type { BakeGrid } from '@/features/luts/lut-bake'
import { exportedSize, LutExportSchema } from '@/features/luts/lut-export'
import type { LeftOutStep } from '@/features/luts/lut-export'
import { lutExportSteps } from '@/features/pipeline/lut-export-steps'
import { planSteps } from '@/features/pipeline/pipeline'
import type { LeafStep } from '@/features/pipeline/pipeline'
import { pipelineStepLabel } from '@/features/pipeline/step-problems'

import type { DocumentDao, DocumentRecord } from '../dao/document-dao.ts'
import type { LutRecord } from '../dao/lut-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ValidationError } from '../errors.ts'
import type { DocumentPlanner } from '../render/document-planner.ts'
import { EngineTargetKind } from '../tools/image-engine.ts'
import type { ImageEngine } from '../tools/image-engine.ts'
import { withWorkDirectory } from '../tools/work-directory.ts'
import type { LutService } from './lut-service.ts'

const MISSING_DOCUMENT = 'That image does not exist.'
const BAD_OPTIONS =
  'A LUT is exported on a grid of 17, 33 or 65, as cube or Hald.'

export type LutExportServiceDependencies = {
  documents: DocumentDao
  planner: Pick<DocumentPlanner, 'plan'>
  engine: ImageEngine
  luts: LutService
  workRoot: string
}

/** What the person asks for; checked against `LutExportSchema`, whose defaults fill what is absent. */
export type LutExportRequest = { grid?: number; format?: string }

export type ExportedLut = {
  lut: LutRecord
  leftOut: LeftOutStep[]
}

type Baked = { pixels: Uint8Array; leftOut: LeftOutStep[] }

/**
 * Bakes a document's colour steps into a LUT kept in the library (LUT
 * decisions 1 to 4): a picture of the grid's colours goes through the same
 * engine that draws the document.
 */
export class LutExportService {
  readonly #deps: LutExportServiceDependencies

  constructor(deps: LutExportServiceDependencies) {
    this.#deps = deps
  }

  async export(
    actor: Actor,
    documentId: string,
    request: LutExportRequest,
  ): Promise<ExportedLut> {
    const options = LutExportSchema.safeParse(request)
    if (!options.success) throw new ValidationError(BAD_OPTIONS)
    const document = requireOwned(
      actor,
      await this.#deps.documents.findById(documentId),
      MISSING_DOCUMENT,
    )
    const grid = bakeGrid(exportedSize(options.data))
    const { pixels, leftOut } = await this.#bake(document, grid)
    const lut = await this.#deps.luts.add(
      actor,
      bakedLut(grid, pixels),
      document.name,
    )
    return { lut, leftOut }
  }

  /** The grid's pixels after the document's colour steps, and the steps left out. */
  async #bake(document: DocumentRecord, grid: BakeGrid): Promise<Baked> {
    const { steps, leftOut } = lutExportSteps(document.pipeline)
    const plan = await this.#deps.planner.plan(document, {
      steps: planSteps({ steps }),
    })
    for (const { stepId, message } of plan.skipped)
      leftOut.push({ stepId, name: nameOf(steps, stepId), reason: message })
    return withWorkDirectory(this.#deps.workRoot, async (directory) => {
      const input = path.join(directory, 'grid.png')
      const output = path.join(directory, 'graded.png')
      const { width, height } = grid
      await sharp(grid.pixels, { raw: { width, height, channels: 3 } })
        .png()
        .toFile(input)
      await this.#deps.engine.render({
        input: { kind: 'file', path: input },
        steps: plan.steps,
        target: { kind: EngineTargetKind.Intermediate },
        output,
      })
      const pixels = await sharp(await readFile(output), {
        limitInputPixels: width * height,
      })
        .toColourspace('srgb')
        .removeAlpha()
        .raw()
        .toBuffer()
      return { pixels, leftOut }
    })
  }
}

function nameOf(steps: ReadonlyArray<LeafStep>, stepId: string): string {
  const step = steps.find(({ id }) => id === stepId)
  if (step === undefined) return stepId
  return step.name ?? pipelineStepLabel(step)
}
