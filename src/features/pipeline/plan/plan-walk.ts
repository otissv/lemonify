import { AiStandInKind } from '@/features/ai/ai-stand-ins'
import { aiWorkOf } from '@/features/ai/ai-tools'
import type { AiStandInRule } from '@/features/ai/ai-stand-ins'
import { isLayerStep } from '@/features/pipeline/layer-kinds'
import {
  CLIP_SPAN,
  MASKED_SPAN,
  PipelineStepKind,
} from '@/features/pipeline/pipeline'
import type {
  AiStep,
  ClipSpan,
  MaskedSpan,
  SharpStep,
} from '@/features/pipeline/pipeline'
import {
  aiResultFinish,
  aiResultIdentity,
  aiResultMix,
} from '@/features/pipeline/plan/plan-ai-result'
import type { Canvas } from '@/features/pipeline/canvas'
import {
  subjectMatteKey,
  subjectResizeStep,
  subjectStandIn,
} from '@/features/pipeline/plan/plan-subject'
import {
  isSubjectResize,
  subjectWork,
} from '@/features/smart-crop/subject-resize'
import type { PlannedStepMask } from '@/features/pipeline/plan/plan-mask'
import type {
  AppliedStep,
  PendingAiStep,
  PipelinePlan,
  PlannedAiStep,
  PlannedDepthStep,
  PlanLookups,
  PlanPipelineOptions,
} from '@/features/pipeline/plan/plan-pipeline'
import type {
  PlanBase,
  PlanEngineStep,
  PlanMasked,
  PlanScale,
} from '@/features/pipeline/plan/plan-steps'
import { renderKey } from '@/features/pipeline/plan/render-key'
import type {
  KeyedMasked,
  KeyedStep,
} from '@/features/pipeline/plan/render-key'

/** A group's span with its mask on, planned: its usable steps and its mask. */
export interface PlannedSpan {
  usable: ReadonlyArray<AppliedStep>
  mask: PlannedStepMask
}

/** A clip span, planned (masks decision 14): the usable steps of its base and of the steps clipped to it. */
export interface PlannedClip {
  base: ReadonlyArray<AppliedStep>
  steps: ReadonlyArray<AppliedStep>
}

/** What the walk reads of the usable steps. */
export interface WalkSteps {
  identity: ReadonlyMap<string, KeyedStep>
  shownIdentity: ReadonlyMap<string, KeyedStep>
  resolved: ReadonlyMap<string, PlanEngineStep>
  subPlans: ReadonlyMap<string, PipelinePlan>
  spans: ReadonlyMap<string, PlannedSpan>
  clips: ReadonlyMap<string, PlannedClip>
  /** The planned mask of each AI step whose mask is on. */
  aiMasks: ReadonlyMap<string, PlannedStepMask>
}

/** What the steps of a walk so far add up to. */
export interface Walk {
  base: PlanBase
  steps: Array<PlanEngineStep>
  stepIds: Array<string>
  applied: Array<AppliedStep>
  appliedIdentity: Array<KeyedStep>
  pending: Array<PendingAiStep>
  standIns: Array<string>
  /** Inside a masked span, where an AI result cannot replace the base, since the picture before the span is mixed back in. */
  inSpan: boolean
}

interface WalkContext {
  found: WalkSteps
  /** The canvas the pipeline is planned on, which a mask that shows an AI result evenly lies over. */
  canvas: Canvas
  baseKey: string
  lookups: PlanLookups
  options: PlanPipelineOptions
  waitingLayerIds: Array<string>
  aiSteps: Array<PlannedAiStep>
  depthSteps: Array<PlannedDepthStep>
}

/** A walk from `base` with nothing applied yet. */
export function newWalk(base: PlanBase): Walk {
  return {
    base,
    steps: [],
    stepIds: [],
    applied: [],
    appliedIdentity: [],
    pending: [],
    standIns: [],
    inSpan: false,
  }
}

/** A usable step as the key sees it: as planned, or itself. */
export function identityOf(
  identity: ReadonlyMap<string, KeyedStep>,
  step: AppliedStep,
): KeyedStep {
  const known = identity.get(step.id)
  if (known !== undefined) return known
  if (
    step.kind === PipelineStepKind.EmbeddedDocument ||
    step.kind === MASKED_SPAN ||
    step.kind === CLIP_SPAN ||
    step.kind === PipelineStepKind.PortraitFocus ||
    step.kind === PipelineStepKind.Lut
  ) {
    throw new Error(
      'A picture of its own, a masked group, a clip, a Portrait focus step or a LUT step was applied without being planned.',
    )
  }
  return step
}

function maskedStep(
  mask: PlannedStepMask,
  stepId: string,
  step: PlanEngineStep,
): PlanMasked {
  return maskedSteps(mask, stepId, [step])
}

/** Several engine steps that all come from one pipeline step, shown through its mask. */
function maskedSteps(
  mask: PlannedStepMask,
  stepId: string,
  steps: ReadonlyArray<PlanEngineStep>,
): PlanMasked {
  return {
    kind: 'masked',
    mask: mask.engine,
    steps,
    stepIds: steps.map(() => stepId),
  }
}

/**
 * Draws an AI step's kept result: it starts the picture afresh, unless the
 * step's mask or a group's mixes the picture before it back in (masks
 * decision 7), or its Strength shows it only partly over that picture (AI
 * tools decision 70), when it replaces the picture where it stands. What the
 * step's settings draw over the result follows it (decision 64).
 */
function drawAiResult(
  walk: Walk,
  step: AiStep,
  result: string,
  mask: PlannedStepMask | undefined,
  canvas: Canvas,
): void {
  const finish = aiResultFinish(step)
  const mix = aiResultMix(step, canvas)
  if (mask === undefined && mix === undefined && !walk.inSpan) {
    walk.base = { kind: 'file', path: result }
    walk.steps = finish === undefined ? [] : [finish]
    walk.stepIds = finish === undefined ? [] : [step.id]
    return
  }
  const replaced: PlanEngineStep[] = [{ kind: 'replace', path: result }]
  if (finish !== undefined) replaced.push(finish)
  const drawn: PlanEngineStep[] =
    mix === undefined
      ? replaced
      : [
          {
            kind: 'masked',
            mask: mix,
            steps: replaced,
            stepIds: replaced.map(() => step.id),
          },
        ]
  if (mask !== undefined) {
    walk.steps.push(maskedSteps(mask, step.id, drawn))
    walk.stepIds.push(step.id)
    return
  }
  for (const each of drawn) {
    walk.steps.push(each)
    walk.stepIds.push(step.id)
  }
}

function keyedMasked(
  mask: PlannedStepMask,
  steps: ReadonlyArray<KeyedStep>,
): KeyedMasked {
  return { kind: 'masked', mask: mask.identity, steps }
}

/** The stand-in's step for the engine and the key; none when it passes the picture on. */
function standInStep(rule: AiStandInRule, step: AiStep): PlanScale | undefined {
  const standIn = rule(step)
  if (standIn.kind === AiStandInKind.PassThrough) return undefined
  return { kind: 'scale', factor: standIn.factor }
}

/**
 * Takes an AI step: from its result when it has one (`drawAiResult`), and
 * otherwise waits, or stands in for it when there is a rule for that.
 */
async function walkAiStep(
  walk: Walk,
  step: AiStep,
  key: string,
  context: WalkContext,
): Promise<void> {
  const { lookups, options } = context
  const work = aiWorkOf(step)
  if (walk.pending.length > 0 && options.standIn === undefined) {
    walk.pending.push({ step, work, key })
    return
  }
  const mask = context.found.aiMasks.get(step.id)
  const result = await lookups.aiResultPath(key)
  if (result !== undefined) {
    drawAiResult(walk, step, result, mask, context.canvas)
    walk.applied.push(step)
    walk.appliedIdentity.push(
      mask === undefined ? step : keyedMasked(mask, [step]),
    )
    return
  }
  walk.pending.push({ step, work, key })
  if (options.standIn === undefined) return
  walk.standIns.push(step.id)
  const scale = standInStep(options.standIn, step)
  if (scale === undefined) return
  walk.steps.push(mask === undefined ? scale : maskedStep(mask, step.id, scale))
  walk.stepIds.push(step.id)
  walk.appliedIdentity.push(
    mask === undefined ? scale : keyedMasked(mask, [scale]),
  )
}

/** Draws `step` where it stands, through its own mask when it has one on, and keys it as `identity`. */
function drawWhereItStands(
  walk: Walk,
  stepId: string,
  engine: PlanEngineStep,
  identity: KeyedStep,
  mask: PlannedStepMask | undefined,
): void {
  walk.steps.push(
    mask === undefined ? engine : maskedStep(mask, stepId, engine),
  )
  walk.stepIds.push(stepId)
  walk.appliedIdentity.push(
    mask === undefined ? identity : keyedMasked(mask, [identity]),
  )
}

/**
 * Takes a Subject (AI) resize (AI tools decision 59): it crops by U²-Net's
 * matte of the picture before it, kept under `key` as an AI step's result
 * is. Until the matte is kept it waits, as an AI step waits, or stands in as
 * a plain cover resize to the same size when there is a rule for stand-ins.
 */
async function walkSubjectResize(
  walk: Walk,
  step: SharpStep,
  identity: KeyedStep,
  key: string,
  context: WalkContext,
): Promise<void> {
  const { lookups, options } = context
  const work = subjectWork()
  if (walk.pending.length > 0 && options.standIn === undefined) {
    walk.pending.push({ step, work, key })
    return
  }
  const mask = context.found.aiMasks.get(step.id)
  const matte = await lookups.aiResultPath(key)
  if (matte !== undefined) {
    walk.steps.push(
      mask === undefined
        ? subjectResizeStep(step, matte)
        : maskedStep(mask, step.id, subjectResizeStep(step, matte)),
    )
    walk.stepIds.push(step.id)
    walk.applied.push(step)
    walk.appliedIdentity.push(identity)
    return
  }
  walk.pending.push({ step, work, key })
  if (options.standIn === undefined) return
  walk.standIns.push(step.id)
  const standIn = subjectStandIn(step)
  drawWhereItStands(walk, step.id, standIn, standIn, mask)
}

/**
 * A group with its mask on (masks decision 7): its steps walked on their own
 * from the picture so far, then shown through its mask over that picture.
 * Its AI steps wait or stand in as anywhere else, with the walk around it.
 */
async function walkSpan(
  walk: Walk,
  span: MaskedSpan,
  prefix: ReadonlyArray<KeyedStep>,
  context: WalkContext,
): Promise<void> {
  const planned = context.found.spans.get(span.id)
  if (planned === undefined) {
    throw new Error('A masked group was applied without being planned.')
  }
  const held = context.options.standIn === undefined && walk.pending.length > 0
  const inner: Walk = {
    ...newWalk(walk.base),
    pending: walk.pending,
    standIns: walk.standIns,
    inSpan: true,
  }
  await walkSteps(inner, planned.usable, [...prefix], context)
  if (held || inner.appliedIdentity.length === 0) return
  if (inner.steps.length > 0) {
    walk.steps.push({
      kind: 'masked',
      mask: planned.mask.engine,
      steps: inner.steps,
      stepIds: inner.stepIds,
    })
    walk.stepIds.push(span.id)
  }
  walk.applied.push(...inner.applied)
  walk.appliedIdentity.push(keyedMasked(planned.mask, inner.appliedIdentity))
}

/** A walk inside a span: from the picture so far, sharing what waits and stands in with the walk around it. */
function spanWalk(walk: Walk): Walk {
  return {
    ...newWalk(walk.base),
    pending: walk.pending,
    standIns: walk.standIns,
    inSpan: true,
  }
}

/**
 * A base with steps clipped to it (masks decision 14): the base walked onto
 * the picture so far, then its clipped steps, which the engine shows only
 * where the base drawn alone has pixels. With no clipped step drawn, the base
 * is drawn as it is. AI steps wait or stand in as anywhere else.
 */
async function walkClipSpan(
  walk: Walk,
  span: ClipSpan,
  prefix: ReadonlyArray<KeyedStep>,
  context: WalkContext,
): Promise<void> {
  const planned = context.found.clips.get(span.id)
  if (planned === undefined) {
    throw new Error('A clip was applied without being planned.')
  }
  const held = context.options.standIn === undefined && walk.pending.length > 0
  const keys = [...prefix]
  const base = spanWalk(walk)
  await walkSteps(base, planned.base, keys, context)
  const clipped = spanWalk(walk)
  await walkSteps(clipped, planned.steps, keys, context)
  if (held || base.appliedIdentity.length === 0) return
  walk.applied.push(...base.applied, ...clipped.applied)
  if (clipped.appliedIdentity.length === 0) {
    walk.steps.push(...base.steps)
    walk.stepIds.push(...base.stepIds)
    walk.appliedIdentity.push(...base.appliedIdentity)
    return
  }
  walk.steps.push({
    kind: 'clipped',
    base: base.steps,
    baseStepIds: base.stepIds,
    steps: clipped.steps,
    stepIds: clipped.stepIds,
  })
  walk.stepIds.push(span.id)
  walk.appliedIdentity.push({
    kind: 'clipped',
    base: base.appliedIdentity,
    steps: clipped.appliedIdentity,
  })
}

/** Notes what a picture of its own waits on, and passes its waiting AI steps on. */
function noteSubPlan(
  step: AppliedStep,
  inner: PipelinePlan,
  context: WalkContext,
): void {
  context.aiSteps.push(...inner.aiSteps)
  context.depthSteps.push(...inner.depthSteps)
  if (isLayerStep(step) && inner.pending.length > 0) {
    context.waitingLayerIds.push(step.id)
  }
  context.waitingLayerIds.push(...inner.waitingLayerIds)
}

/**
 * Walks the usable steps in order onto `walk`. `prefix` is every step
 * before them as the key sees it, so an AI step's result is keyed by
 * everything its picture is made of.
 */
async function walkSteps(
  walk: Walk,
  usable: ReadonlyArray<AppliedStep>,
  prefix: Array<KeyedStep>,
  context: WalkContext,
): Promise<void> {
  const { found, baseKey, options } = context
  for (const step of usable) {
    if (step.kind === CLIP_SPAN) {
      await walkClipSpan(walk, step, prefix, context)
      prefix.push(identityOf(found.identity, step))
      continue
    }
    if (step.kind === MASKED_SPAN) {
      await walkSpan(walk, step, prefix, context)
      prefix.push(identityOf(found.identity, step))
      continue
    }
    const inner = found.subPlans.get(step.id)
    if (inner !== undefined) noteSubPlan(step, inner, context)
    if (step.kind === PipelineStepKind.Ai) {
      const key = await renderKey(baseKey, [...prefix, aiResultIdentity(step)])
      context.aiSteps.push({ stepId: step.id, key })
      await walkAiStep(walk, step, key, context)
      prefix.push(identityOf(found.identity, step))
      continue
    }
    if (step.kind === PipelineStepKind.Sharp && isSubjectResize(step)) {
      const key = await subjectMatteKey(baseKey, prefix)
      context.aiSteps.push({ stepId: step.id, key })
      const identity = identityOf(found.identity, step)
      await walkSubjectResize(walk, step, identity, key, context)
      prefix.push(identity)
      continue
    }
    if (step.kind === PipelineStepKind.PortraitFocus) {
      const key = await renderKey(baseKey, prefix)
      const outOfDate = step.depth !== undefined && step.depth.from !== key
      context.depthSteps.push({ stepId: step.id, key, outOfDate })
    }
    prefix.push(identityOf(found.identity, step))
    const holding = options.standIn === undefined
    if (holding && walk.pending.length > 0) {
      if (inner !== undefined) walk.pending.push(...inner.pending)
      continue
    }
    if (inner !== undefined && inner.pending.length > 0) {
      walk.pending.push(...inner.pending)
      if (holding) continue
    }
    const ready = found.resolved.get(step.id)
    if (ready) {
      walk.steps.push(ready)
      walk.stepIds.push(step.id)
    }
    walk.applied.push(step)
    walk.appliedIdentity.push(
      found.shownIdentity.get(step.id) ?? identityOf(found.identity, step),
    )
  }
}

/** Walks a pipeline's usable steps from `base`, and what it adds up to. */
export async function walkPipeline(
  base: PlanBase,
  found: WalkSteps,
  usable: ReadonlyArray<AppliedStep>,
  context: Omit<
    WalkContext,
    'found' | 'waitingLayerIds' | 'aiSteps' | 'depthSteps'
  >,
): Promise<{
  walk: Walk
  waitingLayerIds: Array<string>
  aiSteps: Array<PlannedAiStep>
  depthSteps: Array<PlannedDepthStep>
}> {
  const walk = newWalk(base)
  const waitingLayerIds: Array<string> = []
  const aiSteps: Array<PlannedAiStep> = []
  const depthSteps: Array<PlannedDepthStep> = []
  await walkSteps(walk, usable, [], {
    ...context,
    found,
    waitingLayerIds,
    aiSteps,
    depthSteps,
  })
  return { walk, waitingLayerIds, aiSteps, depthSteps }
}
