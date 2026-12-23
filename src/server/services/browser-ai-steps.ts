import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import sharp from 'sharp'
import type { OutputInfo } from 'sharp'

import { aiStandIn, AiStandInKind } from '@/features/ai/ai-stand-ins'
import { AI_TOOLS } from '@/features/ai/ai-tools'
import { BROWSER_AI_TOOLS } from '@/features/ai/ai-run-place'
import { AiStepResultSaveSchema } from '@/features/ai/browser-ai-step'
import type { AiWork } from '@/features/ai/ai-tools'
import { awaitingPlan } from '@/features/pipeline/plan/plan-pipeline'
import type {
  PipelinePlan,
  PendingAiStep,
} from '@/features/pipeline/plan/plan-pipeline'

import type { DocumentDao, DocumentRecord } from '../dao/document-dao.ts'
import { ResultKind } from '../dao/result-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ConflictError, ValidationError } from '../errors.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { aiStepInput } from '../render/ai-step-input.ts'
import type { DocumentPlanner } from '../render/document-planner.ts'
import type { ImageEngine } from '../tools/image-engine.ts'
import { fileNameForFormat } from '../tools/image-formats.ts'
import { withWorkDirectory } from '../tools/work-directory.ts'
import { checkedInput } from './checked-input.ts'
import { pictureBytes } from './picture-bytes.ts'
import type { ResultService } from './result-service.ts'
import type { UsedItems } from './used-items.ts'

const MISSING_DOCUMENT = 'Document not found.'
const NOT_AN_AI_STEP = 'That step is not an AI step that can run.'
const ALREADY_RUN = 'That AI step has already run.'
const EARLIER_FIRST = 'Run the earlier AI steps first.'
const CHANGED =
  'The picture before the step changed while it ran. Run it again.'
const BAD_RESULT = 'That result cannot be kept.'
const NOT_A_PICTURE = 'The result is not a PNG picture.'

export interface BrowserAiStepsDeps {
  documentDao: Pick<DocumentDao, 'findById'>
  planner: Pick<DocumentPlanner, 'plan'>
  /** Draws the picture before the step, as the GPU worker does. */
  engine: ImageEngine
  results: Pick<ResultService, 'record' | 'find' | 'assertWithinQuota'>
  usedItems: Pick<UsedItems, 'announcePictureChanged'>
  changes: ChangePublisher
  workRoot: string
}

/** The step first in line to run, in the document that keeps its Result. */
interface Waiting {
  record: DocumentRecord
  plan: PipelinePlan
  waiting: PendingAiStep
}

/**
 * AI steps worked out in the browser (AI tools decision 38): the browser is
 * given the picture before the step, drawn as the GPU worker draws it, with
 * the key the step's Result is kept under; what it sends back is checked and
 * kept as that Result, as if a Job had made it. Only a tool that runs in the
 * browser may, only the step first in line, and only while the picture before
 * it is the one the browser was given.
 */
export class BrowserAiSteps {
  readonly #deps: BrowserAiStepsDeps

  constructor(deps: BrowserAiStepsDeps) {
    this.#deps = deps
  }

  /** What the AI runs for the step, so the browser knows whether and how it works it out. */
  async step(
    actor: Actor,
    documentId: string,
    stepId: string,
  ): Promise<AiWork> {
    return (await this.#waiting(actor, documentId, stepId)).waiting.work
  }

  /** The picture before the step as a PNG, and the key its Result is kept under. */
  async picture(
    actor: Actor,
    documentId: string,
    stepId: string,
  ): Promise<{ png: Uint8Array; key: string }> {
    const { plan, waiting } = await this.#waiting(actor, documentId, stepId)
    return withWorkDirectory(this.#deps.workRoot, async (directory) => {
      const input = await this.#input(plan, waiting, directory)
      return { png: new Uint8Array(await readFile(input)), key: waiting.key }
    })
  }

  /** Keeps what the browser worked out as the step's Result, and tells the tabs the picture changed. */
  async save(actor: Actor, input: unknown): Promise<{ resultId: string }> {
    const { documentId, stepId, key, result } = checkedInput(
      AiStepResultSaveSchema,
      input,
      BAD_RESULT,
    )
    const png = pictureBytes(result)
    const { record, plan, waiting } = await this.#waiting(
      actor,
      documentId,
      stepId,
    )
    if (waiting.key !== key) throw new ConflictError(CHANGED)
    const { results, usedItems, changes } = this.#deps
    await results.assertWithinQuota(actor)
    const resultId = await withWorkDirectory(
      this.#deps.workRoot,
      async (directory) => {
        const input = await this.#input(plan, waiting, directory)
        const output = path.join(directory, 'result.png')
        await writeFile(output, await checkedResult(png, waiting, input))
        const kept = await results.record(actor, {
          kind: ResultKind.AiStep,
          key: waiting.key,
          documentId: record.id,
          stepId: waiting.step.id,
          file: output,
          fileName: fileNameForFormat(
            `${record.name}-${waiting.work.tool}`,
            'png',
          ),
          mediaType: 'image/png',
        })
        return kept.id
      },
    )
    await usedItems.announcePictureChanged(
      actor.userId,
      { kind: 'document', id: record.id },
      changes,
    )
    return { resultId }
  }

  async #waiting(
    actor: Actor,
    documentId: string,
    stepId: string,
  ): Promise<Waiting> {
    const record = requireOwned(
      actor,
      await this.#deps.documentDao.findById(documentId),
      MISSING_DOCUMENT,
    )
    const plan = await this.#deps.planner.plan(record)
    const waiting = plan.pending.find(({ step }) => step.id === stepId)
    if (waiting === undefined) {
      throw plan.aiSteps.some((planned) => planned.stepId === stepId)
        ? new ConflictError(ALREADY_RUN)
        : new ValidationError(NOT_AN_AI_STEP)
    }
    // A step inside a document layer is that document's: it runs and keeps it there.
    if (waiting.documentId !== undefined && waiting.documentId !== documentId)
      return this.#waiting(actor, waiting.documentId, stepId)
    if (plan.pending[0] !== waiting) throw new ValidationError(EARLIER_FIRST)
    if (!BROWSER_AI_TOOLS.includes(waiting.work.tool))
      throw new ValidationError(
        `${AI_TOOLS[waiting.work.tool].label} runs only on the server.`,
      )
    return { record, plan, waiting }
  }

  async #input(
    plan: PipelinePlan,
    waiting: PendingAiStep,
    directory: string,
  ): Promise<string> {
    const own = awaitingPlan(plan, waiting.key)
    if (own === undefined) throw new ValidationError(NOT_AN_AI_STEP)
    return aiStepInput(this.#deps.engine, own, directory, 'input.png')
  }
}

/** The size the step gives for a picture of `width` × `height`: the same, or scaled by the tool's factor. */
function resultSize(
  waiting: PendingAiStep,
  width: number,
  height: number,
): { width: number; height: number } {
  const standIn = aiStandIn(waiting.work)
  if (standIn.kind === AiStandInKind.PassThrough) return { width, height }
  return {
    width: Math.round(width * standIn.factor),
    height: Math.round(height * standIn.factor),
  }
}

/** The browser's result as a clean RGBA PNG, refused unless it is a picture of the size the step gives. */
async function checkedResult(
  png: Uint8Array,
  waiting: PendingAiStep,
  input: string,
): Promise<Buffer> {
  const before = await sharp(input).metadata()
  const expected = resultSize(waiting, before.width ?? 0, before.height ?? 0)
  let decoded: { data: Buffer; info: OutputInfo }
  try {
    const image = sharp(png, { failOn: 'error' })
    if ((await image.metadata()).format !== 'png') throw new Error('not png')
    decoded = await image
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
  } catch {
    throw new ValidationError(NOT_A_PICTURE)
  }
  const { width, height } = decoded.info
  if (width !== expected.width || height !== expected.height)
    throw new ValidationError(
      `The result is ${width} × ${height}, not the ${expected.width} × ${expected.height} the step gives.`,
    )
  return sharp(decoded.data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer()
}
