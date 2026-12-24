import { strokeVersion } from '@/features/render-engine/versions/selected-versions'
import { aiStandIn } from '@/features/ai/ai-stand-ins'
import type { Canvas } from '@/features/pipeline/canvas'
import {
  COLOUR_LAYER_KIND,
  GRADIENT_LAYER_KIND,
  INPUT_LAYER_KIND,
  PIXEL_LAYER_KIND,
} from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PlanStep } from '@/features/pipeline/pipeline'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type {
  BrowserVersions,
  PixelLayerKind,
  PictureKind,
} from '@/features/pipeline/plan/browser-versions'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type {
  PendingAiStep,
  PipelinePlan,
  PlannedDepthStep,
  PlanLookups,
  StepProblem,
} from '@/features/pipeline/plan/plan-pipeline'
import type {
  PaintStroke,
  PlanEngineStep,
  PlanClipped,
  PlanMasked,
  PlanPicture,
} from '@/features/pipeline/plan/plan-steps'
import { isSharpOpName } from '@/lib/images/sharp/ops'
import type {
  BrowserVersion,
  StrokeVersion,
} from '@/features/render-engine/browser-version'

/** Where the picture the browser draws starts. */
export const BrowserStartKind = {
  /** The blank canvas, filled in the browser. */
  Canvas: 'canvas',
  /** An image the browser fetched: an AI result's preview copy. */
  Image: 'image',
  /** The server's picture through a step the browser cannot draw (decision 5 of the browser preview to-do). */
  Server: 'server',
} as const

export type BrowserStart =
  | { kind: typeof BrowserStartKind.Canvas; canvas: Canvas }
  | { kind: typeof BrowserStartKind.Image; path: string }
  | {
      kind: typeof BrowserStartKind.Server
      /** The step the server's picture goes through, as a preview `throughStepId` names it. */
      throughStepId: string
      /** The render key of that picture, under which the server keeps it. */
      key: string
    }

/**
 * One step the browser draws, and how, with its options at full size: its
 * browser version works them out at full size and draws at the level the
 * picture is drawn at (decision 27).
 */
export interface BrowserStep {
  /** The pipeline step it comes from: an AI step's id for its stand-in. */
  stepId: string
  step: PlanEngineStep
  version: BrowserVersion
  /** For a picture of its own, the steps drawn on it, each as the browser draws it; for a mask or a clip, the steps it holds. */
  inner?: ReadonlyArray<BrowserStep>
  /** For a clip, its base's steps, each as the browser draws it. */
  base?: ReadonlyArray<BrowserStep>
  /** For a painted layer, how each of its strokes is drawn, in the painting's order. */
  strokes?: ReadonlyArray<StrokeVersion>
}

/** What the browser draws for a pipeline, and what it waits on. */
export interface BrowserRenderPlan {
  start: BrowserStart
  steps: ReadonlyArray<BrowserStep>
  /** AI steps with no result yet, the first of which runs next. */
  pending: ReadonlyArray<PendingAiStep>
  /** AI steps drawn by their stand-in, or passed over (decisions 6 to 8). */
  standIns: ReadonlyArray<string>
  waitingLayerIds: ReadonlyArray<string>
  /** Portrait focus steps, with whether their depth is out of date (AI tools decision 30). */
  depthSteps: ReadonlyArray<PlannedDepthStep>
  skipped: ReadonlyArray<StepProblem>
}

/** The steps a picture is planned from, as `planSteps` opens them, on its canvas. */
export interface PlannedPipeline {
  canvas: Canvas
  steps: ReadonlyArray<PlanStep>
}

/** The kind of each step a plan draws, by id, so its browser version can be found. */
function stepKinds(plan: PipelinePlan): ReadonlyMap<string, string> {
  const kinds = new Map<string, string>()
  for (const step of plan.applied) kinds.set(step.id, step.kind)
  for (const { step } of plan.pending) kinds.set(step.id, step.kind)
  return kinds
}

function isPixelLayerKind(kind: string): kind is PixelLayerKind {
  return (
    kind === PIXEL_LAYER_KIND ||
    kind === INPUT_LAYER_KIND ||
    kind === GRADIENT_LAYER_KIND ||
    kind === COLOUR_LAYER_KIND
  )
}

function isPictureKind(kind: string): kind is PictureKind {
  return (
    kind === PipelineStepKind.EmbeddedDocument ||
    kind === 'document-layer' ||
    kind === 'workflow-layer'
  )
}

interface Drawing {
  versions: BrowserVersions
}

/** The steps of a picture of its own, each as the browser draws it, or undefined when one of them cannot be drawn there. */
function picturesSteps(
  plan: PipelinePlan,
  drawing: Drawing,
): ReadonlyArray<BrowserStep | undefined> {
  const kinds = stepKinds(plan)
  const drawn: Array<BrowserStep | undefined> = []
  for (const [index, step] of plan.steps.entries()) {
    const stepId = plan.stepIds[index]
    if (stepId === undefined) {
      throw new Error('A planned step has no pipeline step.')
    }
    drawn.push(browserStep(stepId, step, kinds.get(stepId), plan, drawing))
  }
  return drawn
}

function browserPicture(
  stepId: string,
  step: PlanPicture,
  kind: string | undefined,
  plan: PipelinePlan,
  drawing: Drawing,
): BrowserStep | undefined {
  if (kind === undefined || !isPictureKind(kind)) return undefined
  const version = drawing.versions.pictures[kind]
  const subPlan = plan.subPlans.get(stepId)
  if (version === undefined || subPlan === undefined) return undefined
  const inner: BrowserStep[] = []
  const steps: PlanEngineStep[] = []
  for (const drawn of picturesSteps(subPlan, drawing)) {
    if (drawn === undefined) return undefined
    inner.push(drawn)
    steps.push(drawn.step)
  }
  return { stepId, step: { ...step, steps }, version, inner }
}

/** A step drawn through its own mask, with the steps inside it as the browser draws them, or undefined when the server draws it. */
function browserMasked(
  stepId: string,
  step: PlanMasked,
  plan: PipelinePlan,
  drawing: Drawing,
): BrowserStep | undefined {
  const version = drawing.versions.stepMask
  if (version === undefined || version.accepts?.(step) === false)
    return undefined
  const drawn = browserInner(step.steps, step.stepIds, plan, drawing)
  if (drawn === undefined) return undefined
  return {
    stepId,
    step: { ...step, steps: drawn.steps },
    version,
    inner: drawn.inner,
  }
}

/** Steps inside a mask or a clip as the browser draws them, or undefined when the server draws one. */
function browserInner(
  steps: ReadonlyArray<PlanEngineStep>,
  stepIds: ReadonlyArray<string>,
  plan: PipelinePlan,
  drawing: Drawing,
): { inner: BrowserStep[]; steps: PlanEngineStep[] } | undefined {
  const kinds = stepKinds(plan)
  const inner: BrowserStep[] = []
  const drawnSteps: PlanEngineStep[] = []
  for (const [index, each] of steps.entries()) {
    const innerId = stepIds[index]
    if (innerId === undefined) {
      throw new Error('A step inside a mask or a clip has no pipeline step.')
    }
    const drawn = browserStep(innerId, each, kinds.get(innerId), plan, drawing)
    if (drawn === undefined) return undefined
    inner.push(drawn)
    drawnSteps.push(drawn.step)
  }
  return { inner, steps: drawnSteps }
}

/** Steps clipped to a base (masks decision 14), with the base and the clipped steps as the browser draws them, or undefined when the server draws it. */
function browserClipped(
  stepId: string,
  step: PlanClipped,
  plan: PipelinePlan,
  drawing: Drawing,
): BrowserStep | undefined {
  const version = drawing.versions.clip
  if (version === undefined || version.accepts?.(step) === false)
    return undefined
  const base = browserInner(step.base, step.baseStepIds, plan, drawing)
  const clipped = browserInner(step.steps, step.stepIds, plan, drawing)
  if (base === undefined || clipped === undefined) return undefined
  return {
    stepId,
    step: { ...step, base: base.steps, steps: clipped.steps },
    version,
    base: base.inner,
    inner: clipped.inner,
  }
}

/** How the browser draws each stroke of a painting, or undefined when a stroke's tool has no version, so the server draws the layer (decision 25). */
export function paintingVersions(
  painting: ReadonlyArray<PaintStroke>,
  versions: BrowserVersions,
): ReadonlyArray<StrokeVersion> | undefined {
  const drawn: StrokeVersion[] = []
  for (const { stroke } of painting) {
    const version = strokeVersion(versions.strokes, stroke)
    if (version === undefined) return undefined
    drawn.push(version)
  }
  return drawn
}

/** The step as the browser draws it, or undefined when it has no browser version. */
function browserStep(
  stepId: string,
  step: PlanEngineStep,
  kind: string | undefined,
  plan: PipelinePlan,
  drawing: Drawing,
): BrowserStep | undefined {
  const { versions } = drawing
  switch (step.kind) {
    case 'scale': {
      const version = versions.aiStandIn
      return version === undefined ? undefined : { stepId, step, version }
    }
    case 'layer': {
      if (kind === undefined || !isPixelLayerKind(kind)) return undefined
      const version = versions.layers[kind]
      const strokes = paintingVersions(step.painting ?? [], versions)
      if (version === undefined || strokes === undefined) return undefined
      return strokes.length === 0
        ? { stepId, step, version }
        : { stepId, step, version, strokes }
    }
    case 'embedded-document':
      return browserPicture(stepId, step, kind, plan, drawing)
    case 'masked':
      return browserMasked(stepId, step, plan, drawing)
    case 'clipped':
      return browserClipped(stepId, step, plan, drawing)
    case 'lut': {
      const version = versions.lut
      return version === undefined ? undefined : { stepId, step, version }
    }
    case 'recipe': {
      const version = versions.recipe
      if (version === undefined || version.accepts?.(step) === false)
        return undefined
      return { stepId, step, version }
    }
    case 'replace':
      return undefined
    case 'mask': {
      const version = versions.maskLayer
      if (version === undefined || version.accepts?.(step) === false)
        return undefined
      return { stepId, step, version }
    }
    case PipelineStepKind.Sharp: {
      if (!isSharpOpName(step.op)) return undefined
      const version = versions.sharp[step.op]
      if (version === undefined) return undefined
      if (version.accepts?.(step) === false) return undefined
      return { stepId, step, version }
    }
  }
}

/** The index of the last step the browser cannot draw, or -1 when it draws them all. */
function lastServerStep(drawn: ReadonlyArray<BrowserStep | undefined>): number {
  for (let index = drawn.length - 1; index >= 0; index -= 1) {
    if (drawn[index] === undefined) return index
  }
  return -1
}

/**
 * What the browser draws for a pipeline (decisions 5 to 8 and 27 of the
 * browser preview to-do): the plan the server would make, with stand-ins for
 * AI steps that have not run, which the browser draws at whatever level the
 * screen needs. The picture starts
 * from the blank canvas or an AI result, or, when a step has no browser
 * version, from the server's picture through the last such step, and the
 * browser draws every step after that.
 */
export async function browserPlan(
  pipeline: PlannedPipeline,
  lookups: PlanLookups,
  versions: BrowserVersions = BROWSER_VERSIONS,
): Promise<BrowserRenderPlan> {
  const { canvas, steps } = pipeline
  const options = { standIn: aiStandIn }
  const plan = await planPipeline(canvas, steps, lookups, options)
  const drawing = { versions }
  const drawn = picturesSteps(plan, drawing)
  const last = lastServerStep(drawn)
  const reported = {
    pending: plan.pending,
    standIns: plan.standIns,
    waitingLayerIds: plan.waitingLayerIds,
    depthSteps: plan.depthSteps,
    skipped: plan.skipped,
  }
  const browserSteps: BrowserStep[] = []
  for (const step of drawn.slice(last + 1)) if (step) browserSteps.push(step)
  if (last < 0) {
    const start: BrowserStart =
      plan.base.kind === 'canvas'
        ? { kind: BrowserStartKind.Canvas, canvas: plan.base.canvas }
        : { kind: BrowserStartKind.Image, path: plan.base.path }
    return { ...reported, start, steps: browserSteps }
  }
  const throughStepId = plan.stepIds[last]
  const index = steps.findIndex((step) => step.id === throughStepId)
  if (throughStepId === undefined || index < 0) {
    throw new Error('The step the server draws through is not in the pipeline.')
  }
  const through = await planPipeline(
    canvas,
    steps.slice(0, index + 1),
    lookups,
    options,
  )
  return {
    ...reported,
    start: {
      kind: BrowserStartKind.Server,
      throughStepId,
      key: await planKey(through),
    },
    steps: browserSteps,
  }
}
