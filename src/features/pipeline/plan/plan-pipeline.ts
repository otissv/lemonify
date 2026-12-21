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
import {
  CLIP_SPAN,
  MASKED_SPAN,
  PipelineStepKind,
  planSteps,
} from '@/features/pipeline/pipeline'
import { layerSettingsOf } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
import { strokeSourceIds } from '@/features/masks/stroke-sources'
import type { StepMask } from '@/features/masks/mask'
import type {
  AiStep,
  EmbeddedDocumentStep,
  ClipSpan,
  MaskLayerStep,
  MaskedSpan,
  LutStep,
  PlanStep,
  PortraitFocusStep,
  SharpStep,
} from '@/features/pipeline/pipeline'
import { LUT_GONE } from '@/features/luts/lut-step'
import {
  DEPTH_GONE,
  DEPTH_NOT_WORKED_OUT,
} from '@/features/portrait-focus/portrait-focus'
import { planMask, planStepMask } from '@/features/pipeline/plan/plan-mask'
import { stepProblem } from '@/features/pipeline/step-problems'

import type { AiStandInRule } from '@/features/ai/ai-stand-ins'
import type {
  PaintStroke,
  PlanBase,
  PlanDepthBlur,
  PlanEngineStep,
  PlanLayer,
  PlanLut,
} from '@/features/pipeline/plan/plan-steps'
import { identityOf, walkPipeline } from '@/features/pipeline/plan/plan-walk'
import type {
  PlannedClip,
  PlannedSpan,
} from '@/features/pipeline/plan/plan-walk'
import type { PlannedStepMask } from '@/features/pipeline/plan/plan-mask'
import { USED_PICTURE, renderKey } from '@/features/pipeline/plan/render-key'
import type {
  KeyedLut,
  KeyedPortraitFocus,
  KeyedStep,
} from '@/features/pipeline/plan/render-key'
import { resolveOperands } from '@/features/pipeline/plan/resolve-operands'
import {
  subjectResizeIdentity,
  waitsOnAi,
} from '@/features/pipeline/plan/plan-subject'
import { isSubjectResize } from '@/features/smart-crop/subject-resize'
import type { AiWork } from '@/features/ai/ai-tools'

/** A step that changes the picture: a Sharp tool, a layer drawn on it, an AI tool, or an embedded document layer placed on it like a layer. */
export type AppliedStep =
  | SharpStep
  | LayerStep
  | AiStep
  | EmbeddedDocumentStep
  | MaskLayerStep
  | PortraitFocusStep
  | LutStep
  | MaskedSpan
  | ClipSpan

/** A Portrait focus step in the picture (AI tools decisions 25 and 30): the render key of the picture before it, and whether its saved depth was worked out from another picture. */
export interface PlannedDepthStep {
  stepId: string
  key: string
  outOfDate: boolean
}

/** A step that waits on AI work with no result yet: an AI step, or a Subject (AI) resize waiting on U²-Net's matte (AI tools decision 59). */
export interface PendingAiStep {
  step: AiStep | SharpStep
  /** What the AI runs for it. */
  work: AiWork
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
  /** Where the owner's Portrait focus depth with this digest can be read, or undefined when no document of theirs keeps it (AI tools decision 40). */
  depth(digest: string): Promise<string | undefined>
  /** The content hash of the User's library LUT and where it can be read, or undefined when it is gone or not theirs. */
  lut(id: string): Promise<PlanLutFile | undefined>
}

/** A stored LUT as planning needs it. */
export interface PlanLutFile {
  contentHash: string
  path: string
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
  /** Every Portrait focus step the picture draws, at any depth, with the key of the picture before it. */
  depthSteps: ReadonlyArray<PlannedDepthStep>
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
  spans: Map<string, PlannedSpan>
  clips: Map<string, PlannedClip>
  aiMasks: Map<string, PlannedStepMask>
  /** Steps of a clip span drawn as they are, whose own masks were already planned with the span. */
  settled: Set<string>
}

type UsableMaps = Omit<UsableSteps, 'originalFrom' | 'usable'>

/** Takes what the steps of a span planned on their own into the steps around them. */
function absorb(into: UsableMaps, inner: UsableSteps): void {
  for (const [id, keyed] of inner.identity) into.identity.set(id, keyed)
  for (const [id, keyed] of inner.shownIdentity)
    into.shownIdentity.set(id, keyed)
  for (const [id, engine] of inner.resolved) into.resolved.set(id, engine)
  for (const [id, plan] of inner.subPlans) into.subPlans.set(id, plan)
  for (const [id, span] of inner.spans) into.spans.set(id, span)
  for (const [id, clip] of inner.clips) into.clips.set(id, clip)
  for (const [id, mask] of inner.aiMasks) into.aiMasks.set(id, mask)
  for (const id of inner.settled) into.settled.add(id)
  into.skipped.push(...inner.skipped)
}

function keyedSteps(found: UsableSteps): KeyedStep[] {
  const keyed: KeyedStep[] = []
  for (const each of found.usable) keyed.push(identityOf(found.identity, each))
  return keyed
}

/**
 * A clip span (masks decision 14), planned: its base and its clipped steps
 * each on their own. A base that draws nothing shows nothing of the steps
 * clipped to it; with no clipped step to apply, the base is drawn as it is.
 */
async function planClipSpan(
  span: ClipSpan,
  canvas: Canvas,
  lookups: PlanLookups,
  options: PlanPipelineOptions,
  into: UsableMaps,
): Promise<{ usable: AppliedStep[]; originalFrom: string | undefined }> {
  const base = await usableSteps(canvas, span.base, lookups, options)
  const clipped = await usableSteps(canvas, span.steps, lookups, options)
  if (base.usable.length === 0) {
    into.skipped.push(...base.skipped, ...clipped.skipped)
    return { usable: [], originalFrom: undefined }
  }
  absorb(into, base)
  for (const step of base.usable) into.settled.add(step.id)
  if (clipped.usable.length === 0) {
    into.skipped.push(...clipped.skipped)
    return { usable: base.usable, originalFrom: base.originalFrom }
  }
  absorb(into, clipped)
  into.clips.set(span.id, { base: base.usable, steps: clipped.usable })
  into.identity.set(span.id, {
    kind: 'clipped',
    base: keyedSteps(base),
    steps: keyedSteps(clipped),
  })
  return { usable: [span], originalFrom: base.originalFrom }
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
  | { state: 'images-gone' }
  | { state: 'ready'; strokes: ReadonlyArray<PaintStroke>; digest: string }

/** The strokes with the library images of each carried mask resolved to files (masks decision 16), or undefined when one is gone. */
async function withMaskImages(
  strokes: ReadonlyArray<PaintStroke>,
  imageOf: ImageLookup,
): Promise<ReadonlyArray<PaintStroke> | undefined> {
  const resolved: PaintStroke[] = []
  for (const paint of strokes) {
    const ids = strokeSourceIds(paint.stroke)
    if (ids.length === 0) {
      resolved.push(paint)
      continue
    }
    const maskImages: Record<string, string> = {}
    for (const id of ids) {
      const image = await imageOf(id)
      if (image === undefined) return undefined
      maskImages[id] = image.path
    }
    resolved.push({ ...paint, maskImages })
  }
  return resolved
}

/** The strokes of a pixel layer's painting; gone when they are not all stored. */
async function planPainting(
  step: LayerStep,
  lookups: PlanLookups,
  imageOf: ImageLookup,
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
  const resolved = await withMaskImages(strokes, imageOf)
  if (resolved === undefined) return { state: 'images-gone' }
  return { state: 'ready', strokes: resolved, digest: last.digest }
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
  const spans = new Map<string, PlannedSpan>()
  const clips = new Map<string, PlannedClip>()
  const aiMasks = new Map<string, PlannedStepMask>()
  const settled = new Set<string>()
  const maps: UsableMaps = {
    identity,
    shownIdentity,
    resolved,
    skipped,
    subPlans,
    spans,
    clips,
    aiMasks,
    settled,
  }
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
    if (step.kind === CLIP_SPAN) {
      const clip = await planClipSpan(step, canvas, lookups, options, maps)
      originalFrom ??= clip.originalFrom
      usable.push(...clip.usable)
      continue
    }
    if (step.kind === MASKED_SPAN) {
      const inner = await usableSteps(canvas, step.steps, lookups, options)
      absorb(maps, inner)
      originalFrom ??= inner.originalFrom
      const planned = await planStepMask(
        step.mask,
        canvas,
        undefined,
        imageOf,
        (head) => lookups.painting(head),
      )
      if (typeof planned === 'string') {
        skipped.push({ stepId: step.id, message: planned })
        continue
      }
      spans.set(step.id, { usable: inner.usable, mask: planned })
      identity.set(step.id, {
        kind: 'masked',
        mask: planned.identity,
        steps: keyedSteps(inner),
      })
      usable.push(step)
      continue
    }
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
    if (step.kind === PipelineStepKind.PortraitFocus) {
      const planned = await planPortraitFocus(step, lookups)
      if (planned.problem !== undefined)
        skipped.push({ stepId: step.id, message: planned.problem })
      if (planned.identity === undefined) continue
      identity.set(step.id, planned.identity)
      if (planned.engine !== undefined) resolved.set(step.id, planned.engine)
      usable.push(step)
      continue
    }
    const problem = stepProblem(step)
    if (problem !== undefined) {
      skipped.push({ stepId: step.id, message: problem })
      continue
    }
    if (step.kind === PipelineStepKind.Lut) {
      const planned = await planLut(step, lookups)
      if (planned === undefined) {
        skipped.push({ stepId: step.id, message: LUT_GONE })
        continue
      }
      identity.set(step.id, planned.identity)
      resolved.set(step.id, planned.engine)
      usable.push(step)
      continue
    }
    if (isLayerStep(step)) {
      const plan = await layerKind(step).plan(step, imageOf, canvas)
      if (plan.state === 'gone') {
        skipped.push({ stepId: step.id, message: IMAGE_GONE })
        continue
      }
      const painting = await planPainting(step, lookups, imageOf)
      if (painting.state === 'gone') {
        skipped.push({ stepId: step.id, message: PAINTING_GONE })
        continue
      }
      if (painting.state === 'images-gone') {
        skipped.push({ stepId: step.id, message: IMAGE_GONE })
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
      if (plan.state === 'painted') {
        resolved.set(step.id, engineLayer(step, undefined, plan.strokes))
        identity.set(step.id, plan.identity)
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
    if (step.kind === PipelineStepKind.Sharp && isSubjectResize(step)) {
      identity.set(step.id, subjectResizeIdentity(step))
      usable.push(step)
      continue
    }
    if (step.kind === PipelineStepKind.Sharp) {
      const { mask: _mask, ...work } = step
      const operands = await resolveOperands(work, pathOf)
      if (operands.problem !== undefined) {
        skipped.push({ stepId: step.id, message: operands.problem })
        continue
      }
      resolved.set(step.id, operands.step)
      identity.set(step.id, contentIdentity(work, hashes))
    }
    usable.push(step)
  }
  const found = { ...maps, originalFrom, usable }
  return withStepMasks(found, canvas, imageOf, lookups)
}

/** A LUT step, keyed by the content of its LUT; undefined when that is gone. */
async function planLut(
  step: LutStep,
  lookups: PlanLookups,
): Promise<{ identity: KeyedLut; engine: PlanLut } | undefined> {
  const { lutId, input, blend } = step
  const file = lutId === undefined ? undefined : await lookups.lut(lutId)
  if (file === undefined) return undefined
  const kind = PipelineStepKind.Lut
  return {
    identity: { kind, lut: file.contentHash, input, blend },
    engine: {
      kind,
      lut: file.path,
      input,
      ...(blend === undefined ? {} : { blend }),
    },
  }
}

interface PlannedPortraitFocus {
  identity?: KeyedPortraitFocus
  engine?: PlanDepthBlur
  problem?: string
}

/**
 * A Portrait focus step (AI tools decisions 25, 26 and 40): a blur by the
 * depth kept with its document, keyed by the depth's digest. Before its depth
 * is worked out it passes the picture through, and is still walked, so the
 * picture before it has a key; when its depth is not kept it is left out.
 */
async function planPortraitFocus(
  step: PortraitFocusStep,
  lookups: PlanLookups,
): Promise<PlannedPortraitFocus> {
  const { settings, depth } = step
  const kind = PipelineStepKind.PortraitFocus
  if (depth === undefined)
    return {
      identity: { kind, settings, depth: null },
      problem: DEPTH_NOT_WORKED_OUT,
    }
  const path = await lookups.depth(depth.digest)
  if (path === undefined) return { problem: DEPTH_GONE }
  return {
    identity: { kind, settings, depth: depth.digest },
    engine: { kind: 'depth-blur', depth: path, settings },
  }
}

/** Whether a step's own mask lies over the canvas, or follows the step's placement: a layer's or an embedded document layer's mask that is not pinned. */
function maskPlacement(
  step: AppliedStep,
  stepMask: StepMask,
): LayerSettings | undefined {
  if (stepMask.pinned) return undefined
  if (isLayerStep(step) || step.kind === PipelineStepKind.EmbeddedDocument)
    return layerSettingsOf(step)
  return undefined
}

/**
 * Each usable step with a mask that is on, drawn only where its mask shows
 * (masks decisions 3, 5 and 7): the engine mixes the picture the step makes
 * with the picture before it by the mask, and the key holds the mask. A step
 * whose mask reads an image or painting that is gone is left out.
 */
async function withStepMasks(
  found: UsableSteps,
  canvas: Canvas,
  imageOf: ImageLookup,
  lookups: PlanLookups,
): Promise<UsableSteps> {
  const usable: AppliedStep[] = []
  for (const step of found.usable) {
    const stepMask =
      step.kind === PipelineStepKind.MaskLayer ||
      step.kind === MASKED_SPAN ||
      step.kind === CLIP_SPAN ||
      found.settled.has(step.id)
        ? undefined
        : step.mask
    if (stepMask === undefined || !stepMask.enabled) {
      usable.push(step)
      continue
    }
    const planned = await planStepMask(
      stepMask,
      canvas,
      maskPlacement(step, stepMask),
      imageOf,
      (head) => lookups.painting(head),
    )
    if (typeof planned === 'string') {
      found.skipped.push({ stepId: step.id, message: planned })
      continue
    }
    const keyed = (inner: KeyedStep): KeyedStep => ({
      kind: 'masked',
      mask: planned.identity,
      steps: [inner],
    })
    found.identity.set(step.id, keyed(identityOf(found.identity, step)))
    usable.push(step)
    if (waitsOnAi(step)) {
      found.aiMasks.set(step.id, planned)
      continue
    }
    const resolved = found.resolved.get(step.id)
    if (resolved === undefined) {
      if (step.kind === PipelineStepKind.PortraitFocus) continue
      throw new Error('A step with a mask was planned without its picture.')
    }
    found.resolved.set(step.id, {
      kind: 'masked',
      mask: planned.engine,
      steps: [resolved],
      stepIds: [step.id],
    })
    const shown = found.shownIdentity.get(step.id)
    if (shown !== undefined) found.shownIdentity.set(step.id, keyed(shown))
  }
  return { ...found, usable }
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
  const baseKey = canvasIdentity(canvas)
  const { walk, waitingLayerIds, aiSteps, depthSteps } = await walkPipeline(
    { kind: 'canvas', canvas },
    found,
    found.usable,
    { baseKey, canvas, lookups, options },
  )
  const fullIdentity: KeyedStep[] = []
  for (const step of found.usable)
    fullIdentity.push(identityOf(found.identity, step))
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
    subPlans: found.subPlans,
    fullIdentity,
    depthSteps,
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

/** The Portrait focus steps whose depth was worked out from another picture than the one before them now (AI tools decision 30). */
export function outOfDateDepthIds(
  plan: Pick<PipelinePlan, 'depthSteps'>,
): string[] {
  const ids: string[] = []
  for (const { stepId, outOfDate } of plan.depthSteps)
    if (outOfDate) ids.push(stepId)
  return ids
}

/** The render key of everything a plan applies. */
export function planKey(plan: PipelinePlan): Promise<string> {
  return renderKey(plan.baseKey, plan.appliedIdentity)
}
