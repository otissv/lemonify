import { canvasIdentity } from '@/features/pipeline/canvas'
import type { Canvas } from '@/features/pipeline/canvas'
import { PAINTING_GONE } from '@/features/painting/painting'
import {
  isPixelLayer,
  isLayerStep,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import type {
  PixelLayerStep,
  ImageLookup,
  LayerStep,
  UsedItem,
} from '@/features/pipeline/layer-kinds'
import { MAX_NESTING_DEPTH } from '@/features/pipeline/pipeline-limits'
import { remapStepSources } from '@/features/pipeline/image-operands'
import { PipelineStepKind, planSteps } from '@/features/pipeline/pipeline'
import { layerSettingsOf } from '@/features/pipeline/layer'
import type {
  AiStep,
  EmbeddedDocumentStep,
  MaskLayerStep,
  PlanStep,
  SharpStep,
} from '@/features/pipeline/pipeline'
import { planMask } from '@/features/pipeline/plan/plan-mask'
import { stepProblem } from '@/features/pipeline/step-problems'

import { AiStandInKind } from '@/features/ai/ai-stand-ins'
import type { AiStandInRule } from '@/features/ai/ai-stand-ins'
import type {
  PaintStroke,
  PlanBase,
  PlanEngineStep,
  PlanLayer,
  PlanScale,
} from '@/features/pipeline/plan/plan-steps'
import { USED_PICTURE, renderKey } from '@/features/pipeline/plan/render-key'
import type { KeyedStep } from '@/features/pipeline/plan/render-key'
import { resolveOperands } from '@/features/pipeline/plan/resolve-operands'

/** A step that changes the picture: a Sharp tool, a layer drawn on it, an AI tool, or an embedded document layer placed on it like a layer. */
export type AppliedStep =
  | SharpStep
  | LayerStep
  | AiStep
  | EmbeddedDocumentStep
  | MaskLayerStep

export interface PendingAiStep {
  step: AiStep
  key: string
  /** The used document that runs and keeps the step, when it is inside a document layer; the document being planned otherwise. */
  documentId?: string
}

/** One use of an AI step in the picture: a step inside a workflow used twice is listed once for each use, under its own key. */
export interface PlannedAiStep {
  stepId: string
  /** The key its Result is stored under. */
  key: string
  /** The used document that runs and keeps the Result, when it is inside a document layer; the item being planned otherwise. */
  documentId?: string
}

export interface StepProblem {
  stepId: string
  message: string
}

const IMAGE_GONE = 'This image is no longer available.'
const DOCUMENT_GONE = 'That document is no longer available.'
const WORKFLOW_GONE = 'That workflow is no longer available.'
const TOO_DEEP_USED = `Layers that use other documents and workflows go at most ${MAX_NESTING_DEPTH} deep.`

/** What planning needs to know about a stored image. */
export interface PlanSource {
  contentHash: string
  path: string
  width: number
  height: number
}

/** The picture a document layer or workflow layer draws: the used item's steps on its own canvas. */
export interface UsedPicture {
  canvas: Canvas
  steps: ReadonlyArray<PlanStep>
}

export interface PlanLookups {
  /** The stored image of an AI Step's Result, found by its key; undefined when none exists yet. */
  aiResultPath(key: string): Promise<string | undefined>
  /** A stored image's content hash and file, or undefined when it is gone or not the User's. */
  source(sourceId: string): Promise<PlanSource | undefined>
  /** The picture a document layer or workflow layer draws, or undefined when what it uses is gone or not the User's. */
  used(item: UsedItem): Promise<UsedPicture | undefined>
  /** The strokes of the owner's painting whose newest stroke is `head`, first to last, or undefined when they are not stored. */
  painting(head: string): Promise<ReadonlyArray<PaintStroke> | undefined>
}

/** What it takes to show a Pipeline: where to start and which steps to apply. */
export interface PipelinePlan {
  /** What the base is, as the render key sees it: the canvas, which is the same wherever the pipeline is. */
  baseKey: string
  /** What the steps start from: the blank canvas, or the last AI Step's Result. */
  base: PlanBase
  /** The first image the pipeline draws, whose format an export "same as original" keeps. */
  originalFrom: string | undefined
  /** Steps for the engine, in order, with second images and layer images resolved to files. */
  steps: ReadonlyArray<PlanEngineStep>
  /** The pipeline step each of `steps` comes from, in the same order: an AI step's id for its stand-in. */
  stepIds: ReadonlyArray<string>
  /** Every step the plan covers, in order. */
  applied: ReadonlyArray<AppliedStep>
  /** The same steps as the render key sees them: images named by their content, not their id, so a key means the same on every machine. */
  appliedIdentity: ReadonlyArray<KeyedStep>
  /** Enabled AI Steps with no Result yet, in order, each with the key its Result is stored under. The first is what to run next; later steps wait. */
  pending: ReadonlyArray<PendingAiStep>
  /** The AI steps of this pipeline (not of the pictures in it) drawn by their stand-in, or passed over, because they have no result yet. */
  standIns: ReadonlyArray<string>
  /** The document layers and workflow layers, at any depth of groups and embedded document layers, whose picture waits for an AI step in what they use. */
  waitingLayerIds: ReadonlyArray<string>
  /** Steps left out because they are not set up. */
  skipped: ReadonlyArray<StepProblem>
  /** Every use of an AI Step the picture needs, in pipeline order and at any depth, with the key its Result is stored under, whether or not it exists yet. */
  aiSteps: ReadonlyArray<PlannedAiStep>
  /** The plan of each embedded document layer that is applied or waiting, by its step id: its own picture, steps and AI steps. */
  subPlans: ReadonlyMap<string, PipelinePlan>
  /** Every step that can be applied, as the key sees it, whether or not it waits for an AI step before it. */
  fullIdentity: ReadonlyArray<KeyedStep>
}

interface UsableSteps {
  originalFrom: string | undefined
  usable: Array<AppliedStep>
  identity: Map<string, KeyedStep>
  /** How a picture of its own is keyed where it is drawn: by the steps it applies, stand-ins included, where `identity` assumes every AI result. */
  shownIdentity: Map<string, KeyedStep>
  resolved: Map<string, PlanEngineStep>
  skipped: Array<StepProblem>
  subPlans: Map<string, PipelinePlan>
}

/** The step with its second images named by their content hash, which is the same wherever the image is stored. */
function contentIdentity(
  step: SharpStep,
  hashes: ReadonlyMap<string, string>,
): SharpStep {
  const renamed = remapStepSources(step, hashes)
  return renamed.kind === PipelineStepKind.Sharp ? renamed : step
}

/** A drawn layer for the engine: its image as a file (none for an empty layer), its painting's strokes, placed by the layer's settings. */
function engineLayer(
  step: LayerStep,
  path: string | undefined,
  painting: ReadonlyArray<PaintStroke> | undefined,
): PlanLayer {
  return {
    kind: 'layer',
    ...(path === undefined ? {} : { path }),
    ...(painting === undefined ? {} : { painting }),
    ...layerSettingsOf(step),
  }
}

type PaintingPlan =
  | { state: 'none' }
  | { state: 'gone' }
  | { state: 'ready'; strokes: ReadonlyArray<PaintStroke>; digest: string }

/** The strokes of a pixel layer's painting; gone when they are not all stored. */
async function planPainting(
  step: LayerStep,
  lookups: PlanLookups,
): Promise<PaintingPlan> {
  if (!isPixelLayer(step) || step.painting === undefined) {
    return { state: 'none' }
  }
  const strokes = await lookups.painting(step.painting.head)
  const last = strokes?.at(-1)
  if (
    strokes === undefined ||
    last === undefined ||
    strokes.length !== step.painting.count
  ) {
    return { state: 'gone' }
  }
  return { state: 'ready', strokes, digest: last.digest }
}

/** The layer as the render key sees it: its painting named by the digest of its strokes, which is its content, never by stroke ids, which a User chooses. */
function paintedIdentity(
  identity: LayerStep,
  painting: PaintingPlan,
): LayerStep {
  if (painting.state !== 'ready' || !isPixelLayer(identity)) return identity
  const keyed: PixelLayerStep = {
    ...identity,
    painting: { head: painting.digest, count: painting.strokes.length },
  }
  return keyed
}

/** The embedded document layer's own plan: its steps, groups opened and embedded document layers in it planned in turn, on a picture the size of the canvas it is placed on. */
function planEmbeddedDocument(
  embedded: EmbeddedDocumentStep,
  canvas: Canvas,
  lookups: PlanLookups,
  options: PlanPipelineOptions,
): Promise<PipelinePlan> {
  return planPipeline(canvas, planSteps(embedded), lookups, options)
}

/** The plan of a used document, whose AI steps that document runs and keeps. */
function ownedBy(plan: PipelinePlan, item: UsedItem): PipelinePlan {
  if (item.kind !== 'document') return plan
  const aiSteps: PlannedAiStep[] = []
  for (const planned of plan.aiSteps) {
    aiSteps.push(
      planned.documentId === undefined
        ? { ...planned, documentId: item.documentId }
        : planned,
    )
  }
  const pending: PendingAiStep[] = []
  for (const waiting of plan.pending) {
    pending.push(
      waiting.documentId === undefined
        ? { ...waiting, documentId: item.documentId }
        : waiting,
    )
  }
  return { ...plan, pending, aiSteps }
}

/** The plan of what a document layer or workflow layer draws, or why it cannot be drawn. */
async function planUsed(
  item: UsedItem,
  lookups: PlanLookups,
  options: PlanPipelineOptions,
): Promise<PipelinePlan | string> {
  const depth = options.depth ?? 0
  if (depth >= MAX_NESTING_DEPTH) return TOO_DEEP_USED
  const used = await lookups.used(item)
  if (used === undefined) {
    return item.kind === 'document' ? DOCUMENT_GONE : WORKFLOW_GONE
  }
  const inner = await planPipeline(used.canvas, used.steps, lookups, {
    ...options,
    depth: depth + 1,
  })
  return ownedBy(inner, item)
}

/** Steps that can be applied, in order, each resolved to what the engine needs. */
async function usableSteps(
  canvas: Canvas,
  steps: ReadonlyArray<PlanStep>,
  lookups: PlanLookups,
  options: PlanPipelineOptions,
): Promise<UsableSteps> {
  const usable: Array<AppliedStep> = []
  const shownIdentity = new Map<string, KeyedStep>()
  const resolved = new Map<string, PlanEngineStep>()
  const skipped: Array<StepProblem> = []
  const hashes = new Map<string, string>()
  const identity = new Map<string, KeyedStep>()
  const subPlans = new Map<string, PipelinePlan>()
  const imageOf: ImageLookup = async (id) => {
    const source = await lookups.source(id)
    if (source !== undefined) hashes.set(id, source.contentHash)
    return source
  }
  const pathOf = async (id: string): Promise<string | undefined> =>
    (await imageOf(id))?.path
  let originalFrom: string | undefined
  for (const step of steps) {
    if (!step.enabled) continue
    if (step.kind === PipelineStepKind.EmbeddedDocument) {
      const inner = await planEmbeddedDocument(step, canvas, lookups, options)
      skipped.push(...inner.skipped)
      subPlans.set(step.id, inner)
      resolved.set(step.id, {
        ...layerSettingsOf(step),
        kind: 'embedded-document',
        input: inner.base,
        steps: inner.steps,
      })
      identity.set(step.id, {
        ...layerSettingsOf(step),
        kind: PipelineStepKind.EmbeddedDocument,
        base: inner.baseKey,
        steps: inner.fullIdentity,
      })
      shownIdentity.set(step.id, {
        ...layerSettingsOf(step),
        kind: PipelineStepKind.EmbeddedDocument,
        base: inner.baseKey,
        steps: inner.appliedIdentity,
      })
      usable.push(step)
      continue
    }
    const problem = stepProblem(step)
    if (problem !== undefined) {
      skipped.push({ stepId: step.id, message: problem })
      continue
    }
    if (isLayerStep(step)) {
      const plan = await layerKind(step).plan(step, imageOf)
      if (plan.state === 'gone') {
        skipped.push({ stepId: step.id, message: IMAGE_GONE })
        continue
      }
      const painting = await planPainting(step, lookups)
      if (painting.state === 'gone') {
        skipped.push({ stepId: step.id, message: PAINTING_GONE })
        continue
      }
      const strokes = painting.state === 'ready' ? painting.strokes : undefined
      if (plan.state === 'empty') {
        if (strokes === undefined) continue
        resolved.set(step.id, engineLayer(step, undefined, strokes))
        identity.set(step.id, paintedIdentity(step, painting))
        usable.push(step)
        continue
      }
      if (plan.state === 'used') {
        const inner = await planUsed(plan.item, lookups, options)
        if (typeof inner === 'string') {
          skipped.push({ stepId: step.id, message: inner })
          continue
        }
        skipped.push(...inner.skipped)
        subPlans.set(step.id, inner)
        resolved.set(step.id, {
          ...layerSettingsOf(step),
          kind: 'embedded-document',
          input: inner.base,
          steps: inner.steps,
        })
        identity.set(step.id, {
          ...layerSettingsOf(step),
          kind: USED_PICTURE,
          base: inner.baseKey,
          steps: inner.fullIdentity,
        })
        shownIdentity.set(step.id, {
          ...layerSettingsOf(step),
          kind: USED_PICTURE,
          base: inner.baseKey,
          steps: inner.appliedIdentity,
        })
        usable.push(step)
        continue
      }
      originalFrom ??= plan.path
      resolved.set(step.id, engineLayer(step, plan.path, strokes))
      identity.set(step.id, paintedIdentity(plan.identity, painting))
    }
    if (step.kind === PipelineStepKind.MaskLayer) {
      const planned = await planMask(step.mask, canvas, imageOf, (head) =>
        lookups.painting(head),
      )
      if (typeof planned === 'string') {
        skipped.push({ stepId: step.id, message: planned })
        continue
      }
      resolved.set(step.id, planned.engine)
      identity.set(step.id, planned.identity)
    }
    if (step.kind === PipelineStepKind.Sharp) {
      const operands = await resolveOperands(step, pathOf)
      if (operands.problem !== undefined) {
        skipped.push({ stepId: step.id, message: operands.problem })
        continue
      }
      resolved.set(step.id, operands.step)
      identity.set(step.id, contentIdentity(step, hashes))
    }
    usable.push(step)
  }
  return {
    originalFrom,
    usable,
    identity,
    shownIdentity,
    resolved,
    skipped,
    subPlans,
  }
}

export interface PlanPipelineOptions {
  /**
   * What stands in for an AI step that has no result yet. Given, the walk goes
   * on past it, drawing the stand-in and the steps after it (decisions 6 to 8
   * of the browser preview to-do), as the canvas and its small pictures do.
   * Left out, the walk stops there and everything after it waits, as an
   * export and an AI run need.
   */
  standIn?: AiStandInRule
  /** How many document layers and workflow layers lead to this pipeline. */
  depth?: number
}

/** What the steps of a walk so far add up to. */
interface Walk {
  base: PlanBase
  steps: Array<PlanEngineStep>
  stepIds: Array<string>
  applied: Array<AppliedStep>
  appliedIdentity: Array<KeyedStep>
  pending: Array<PendingAiStep>
  standIns: Array<string>
}

/** The stand-in's step for the engine and the key; none when it passes the picture on. */
function standInStep(rule: AiStandInRule, step: AiStep): PlanScale | undefined {
  const standIn = rule(step)
  if (standIn.kind === AiStandInKind.PassThrough) return undefined
  return { kind: 'scale', factor: standIn.factor }
}

/** Takes an AI step: from its result when it has one, and otherwise waits, or stands in for it when there is a rule for that. */
async function walkAiStep(
  walk: Walk,
  step: AiStep,
  key: string,
  lookups: PlanLookups,
  options: PlanPipelineOptions,
): Promise<void> {
  if (walk.pending.length > 0 && options.standIn === undefined) {
    walk.pending.push({ step, key })
    return
  }
  const result = await lookups.aiResultPath(key)
  if (result !== undefined) {
    walk.base = { kind: 'file', path: result }
    walk.steps = []
    walk.stepIds = []
    walk.applied.push(step)
    walk.appliedIdentity.push(step)
    return
  }
  walk.pending.push({ step, key })
  if (options.standIn === undefined) return
  walk.standIns.push(step.id)
  const scale = standInStep(options.standIn, step)
  if (scale === undefined) return
  walk.steps.push(scale)
  walk.stepIds.push(step.id)
  walk.appliedIdentity.push(scale)
}

/**
 * Works out how to show `steps` on `canvas`. The picture starts as the blank
 * canvas, and the steps run on it in order, up to the last AI Step that has a
 * Result (which then is what they start from): Sharp steps change the picture
 * and layers are drawn onto it. An AI Step with no Result stops the walk, and
 * everything after it waits, unless `options.standIn` says what stands in
 * for it.
 */
export async function planPipeline(
  canvas: Canvas,
  steps: ReadonlyArray<PlanStep>,
  lookups: PlanLookups,
  options: PlanPipelineOptions = {},
): Promise<PipelinePlan> {
  const found = await usableSteps(canvas, steps, lookups, options)
  const { usable, identity, shownIdentity, resolved, subPlans } = found
  const baseKey = canvasIdentity(canvas)
  const walk: Walk = {
    base: { kind: 'canvas', canvas },
    steps: [],
    stepIds: [],
    applied: [],
    appliedIdentity: [],
    pending: [],
    standIns: [],
  }
  const identityOf = (step: AppliedStep): KeyedStep => {
    const known = identity.get(step.id)
    if (known !== undefined) return known
    if (step.kind === PipelineStepKind.EmbeddedDocument) {
      throw new Error(
        'An embedded document layer was applied without being planned.',
      )
    }
    return step
  }
  const waitingLayerIds: Array<string> = []
  const aiSteps: PlannedAiStep[] = []
  for (const [index, step] of usable.entries()) {
    const inner = subPlans.get(step.id)
    if (inner !== undefined) {
      aiSteps.push(...inner.aiSteps)
      if (isLayerStep(step) && inner.pending.length > 0) {
        waitingLayerIds.push(step.id)
      }
      waitingLayerIds.push(...inner.waitingLayerIds)
    }
    if (step.kind === PipelineStepKind.Ai) {
      const key = await renderKey(
        baseKey,
        usable.slice(0, index + 1).map(identityOf),
      )
      aiSteps.push({ stepId: step.id, key })
      await walkAiStep(walk, step, key, lookups, options)
      continue
    }
    const holding = options.standIn === undefined
    if (holding && walk.pending.length > 0) {
      if (inner !== undefined) walk.pending.push(...inner.pending)
      continue
    }
    if (inner !== undefined && inner.pending.length > 0) {
      walk.pending.push(...inner.pending)
      if (holding) continue
    }
    const ready = resolved.get(step.id)
    if (ready) {
      walk.steps.push(ready)
      walk.stepIds.push(step.id)
    }
    walk.applied.push(step)
    walk.appliedIdentity.push(shownIdentity.get(step.id) ?? identityOf(step))
  }
  return {
    baseKey,
    base: walk.base,
    originalFrom: found.originalFrom,
    steps: walk.steps,
    stepIds: walk.stepIds,
    applied: walk.applied,
    appliedIdentity: walk.appliedIdentity,
    pending: walk.pending,
    standIns: walk.standIns,
    waitingLayerIds,
    skipped: found.skipped,
    aiSteps,
    subPlans,
    fullIdentity: usable.map(identityOf),
  }
}

/**
 * The plan whose picture the waiting AI step with Result key `key` works on
 * when it runs: the plan of the embedded document layer, document layer or
 * workflow layer that holds it, or `plan` itself. A key names one step on one
 * picture, so a workflow used twice has a plan for each. Undefined when no
 * step with that key waits in `plan`.
 */
export function awaitingPlan(
  plan: PipelinePlan,
  key: string,
): PipelinePlan | undefined {
  for (const inner of plan.subPlans.values()) {
    const found = awaitingPlan(inner, key)
    if (found !== undefined) return found
  }
  return plan.pending.some((waiting) => waiting.key === key) ? plan : undefined
}

/** The render key of everything a plan applies. */
export function planKey(plan: PipelinePlan): Promise<string> {
  return renderKey(plan.baseKey, plan.appliedIdentity)
}
