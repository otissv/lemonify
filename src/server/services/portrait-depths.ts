import { readFile } from 'node:fs/promises'
import path from 'node:path'

import sharp from 'sharp'

import type { DocumentView } from '@/features/documents/document'
import { findStep } from '@/features/pipeline/pipeline'
import type { PortraitFocusStep } from '@/features/pipeline/pipeline'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { planKey } from '@/features/pipeline/plan/plan-pipeline'
import { stepsBefore } from '@/features/pipeline/step-input'
import { DEPTH_GONE } from '@/features/portrait-focus/portrait-focus'
import type {
  PortraitDepthSave,
  PortraitFocusAt,
} from '@/features/portrait-focus/portrait-focus-requests'

import type { DocumentDao, DocumentRecord } from '../dao/document-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts'
import type { DocumentPlanner } from '../render/document-planner.ts'
import { EngineTargetKind } from '../tools/image-engine.ts'
import type { ImageEngine } from '../tools/image-engine.ts'
import { withWorkDirectory } from '../tools/work-directory.ts'
import { storedDepth } from '../portrait/depth-records.ts'
import type { DepthRecord } from '../portrait/depth-records.ts'
import type { DocumentService } from './document-service.ts'

/** How often a depth or focus is saved again when the document changed between reading and saving it. */
const SAVE_ATTEMPTS = 3
const MISSING_DOCUMENT = 'Document not found.'
const STEP_GONE = 'That step is no longer in the pipeline.'
const NOT_PORTRAIT_FOCUS = 'That step is not Portrait focus.'
const AI_FIRST = 'Run the AI steps before Portrait focus first.'
const NOT_AN_IMAGE = 'The depth is not an image.'
const NO_DEPTH = 'Work out the depth first.'
const OFF_CANVAS = 'That point is not on the canvas.'
export const NO_SUCH_DEPTH = 'That depth does not exist.'
const MAX_GREY = 255

export interface PortraitDepthsDeps {
  documents: Pick<DocumentService, 'get' | 'change'>
  documentDao: Pick<DocumentDao, 'findById' | 'findDepth' | 'ownedDepth'>
  planner: Pick<DocumentPlanner, 'plan'>
  /** Draws the picture before the step, as every render does. */
  engine: ImageEngine
  workRoot: string
}

/** A Portrait focus step of a document, checked. */
export interface DepthTarget {
  record: DocumentRecord
  step: PortraitFocusStep
}

/**
 * The depths of Portrait focus steps (AI tools decisions 25, 28 and 30),
 * wherever they are worked out: the picture before a step is drawn as every
 * render draws it, the depth the Depth map model gives for it is kept with
 * the document (decision 40) and named by the step with the render key of
 * that picture, so the planner can tell when the picture before it has
 * changed since.
 */
export class PortraitDepths {
  readonly #deps: PortraitDepthsDeps

  constructor(deps: PortraitDepthsDeps) {
    this.#deps = deps
  }

  /** The document's Portrait focus step `stepId`; refused when it is gone or of another kind. */
  async target(
    actor: Actor,
    documentId: string,
    stepId: string,
  ): Promise<DepthTarget> {
    const record = requireOwned(
      actor,
      await this.#deps.documentDao.findById(documentId),
      MISSING_DOCUMENT,
    )
    return { record, step: portraitFocusIn(record, stepId) }
  }

  /** Draws the picture before the step to `output` as a PNG, and gives its render key; refused while an AI step before it has no result. */
  async renderBefore(target: DepthTarget, output: string): Promise<string> {
    const { record, step } = target
    const steps = stepsBefore(record.pipeline, step.id)
    if (steps === undefined) throw new ValidationError(STEP_GONE)
    const plan = await this.#deps.planner.plan(record, { steps })
    if (plan.pending.length > 0) throw new ValidationError(AI_FIRST)
    await this.#deps.engine.render({
      input: plan.base,
      steps: plan.steps,
      target: { kind: EngineTargetKind.Intermediate },
      output,
    })
    return planKey(plan)
  }

  /** The picture before the step as a PNG and its render key, for the browser to work the depth out from (decision 28). */
  async pictureBefore(
    actor: Actor,
    documentId: string,
    stepId: string,
  ): Promise<{ png: Uint8Array; from: string }> {
    const target = await this.target(actor, documentId, stepId)
    return withWorkDirectory(this.#deps.workRoot, async (directory) => {
      const output = path.join(directory, 'before.png')
      const from = await this.renderBefore(target, output)
      return { png: new Uint8Array(await readFile(output)), from }
    })
  }

  /** Keeps a depth, nearest white, with the document and gives it to the step with the key of the picture it was worked out from. */
  async save(
    actor: Actor,
    request: Omit<PortraitDepthSave, 'depth'>,
    png: Uint8Array,
  ): Promise<DocumentView> {
    await this.target(actor, request.documentId, request.stepId)
    const depth = storedDepth(await greyPng(png))
    return this.change(
      actor,
      request.documentId,
      request.stepId,
      () => ({
        type: 'set-portrait-depth',
        stepId: request.stepId,
        depth: { digest: depth.digest, from: request.from },
      }),
      [depth],
    )
  }

  /** One of the actor's depths as a grey PNG, by its digest; another User's is never found. */
  async ownedPicture(actor: Actor, digest: string): Promise<Uint8Array> {
    const png = await this.#deps.documentDao.ownedDepth(actor.userId, digest)
    if (png === null) throw new NotFoundError(NO_SUCH_DEPTH)
    return png
  }

  /** The depth at a point of the canvas, 0 farthest to 1 nearest, read from the step's saved depth stretched over the canvas. */
  async depthAt(actor: Actor, request: PortraitFocusAt): Promise<number> {
    const { record, step } = await this.target(
      actor,
      request.documentId,
      request.stepId,
    )
    if (step.depth === undefined) throw new ValidationError(NO_DEPTH)
    const { width, height } = record.pipeline.canvas
    if (request.x >= width || request.y >= height)
      throw new ValidationError(OFF_CANVAS)
    const png = await this.#deps.documentDao.findDepth(
      record.id,
      step.depth.digest,
    )
    if (png === null) throw new ValidationError(DEPTH_GONE)
    const size = await sharp(png).metadata()
    const left = Math.floor((request.x / width) * (size.width ?? 1))
    const top = Math.floor((request.y / height) * (size.height ?? 1))
    const pixel = await sharp(png)
      .extractChannel(0)
      .extract({ left, top, width: 1, height: 1 })
      .raw()
      .toBuffer()
    return (pixel[0] ?? 0) / MAX_GREY
  }

  /** Makes a change to the Portrait focus step as the document is now, again when it changed meanwhile. */
  async change(
    actor: Actor,
    documentId: string,
    stepId: string,
    build: (step: PortraitFocusStep) => DocumentChange,
    depths: ReadonlyArray<DepthRecord> = [],
  ): Promise<DocumentView> {
    const { documents } = this.#deps
    for (let attempt = 1; ; attempt += 1) {
      const current = await documents.get(actor, documentId)
      const found = findStep(current.pipeline, stepId)
      if (found === undefined) throw new ValidationError(STEP_GONE)
      if (found.step.kind !== 'portrait-focus')
        throw new ValidationError(NOT_PORTRAIT_FOCUS)
      try {
        return await documents.change(
          actor,
          current.id,
          current.revision,
          build(found.step),
          depths,
        )
      } catch (error) {
        if (!(error instanceof ConflictError) || attempt >= SAVE_ATTEMPTS)
          throw error
      }
    }
  }
}

function portraitFocusIn(
  record: DocumentRecord,
  stepId: string,
): PortraitFocusStep {
  const found = findStep(record.pipeline, stepId)
  if (found === undefined) throw new ValidationError(STEP_GONE)
  if (found.step.kind !== 'portrait-focus')
    throw new ValidationError(NOT_PORTRAIT_FOCUS)
  return found.step
}

/** The first channel of an image as a greyscale PNG; refused when it is not an image. */
async function greyPng(png: Uint8Array): Promise<Uint8Array> {
  try {
    return await sharp(png)
      .extractChannel(0)
      .toColourspace('b-w')
      .png()
      .toBuffer()
  } catch (error) {
    throw new ValidationError(NOT_AN_IMAGE, { cause: error })
  }
}
