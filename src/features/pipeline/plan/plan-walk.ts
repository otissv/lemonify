import { AiStandInKind } from '@/features/ai/ai-stand-ins'
import type { AiStandInRule } from '@/features/ai/ai-stand-ins'
import { isLayerStep } from '@/features/pipeline/layer-kinds'
import { MASKED_SPAN, PipelineStepKind } from '@/features/pipeline/pipeline'
import type { AiStep, MaskedSpan } from '@/features/pipeline/pipeline'
import type { PlannedStepMask } from '@/features/pipeline/plan/plan-mask'
import type {
  AppliedStep,
  PendingAiStep,
  PipelinePlan,
  PlannedAiStep,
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

/** What the walk reads of the usable steps. */
export interface WalkSteps {
  identity: ReadonlyMap<string, KeyedStep>
  shownIdentity: ReadonlyMap<string, KeyedStep>
  resolved: ReadonlyMap<string, PlanEngineStep>
  subPlans: ReadonlyMap<string, PipelinePlan>
  spans: ReadonlyMap<string, PlannedSpan>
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
  baseKey: string
  lookups: PlanLookups
  options: PlanPipelineOptions
  waitingLayerIds: Array<string>
  aiSteps: Array<PlannedAiStep>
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
    step.kind === MASKED_SPAN
  ) {
    throw new Error(
      'A picture of its own or a masked group was applied without being planned.',
    )
  }
  return step
}

function maskedStep(
  mask: PlannedStepMask,
  stepId: string,
  step: PlanEngineStep,
): PlanMasked {
  return { kind: 'masked', mask: mask.engine, steps: [step], stepIds: [stepId] }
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
 * Takes an AI step: from its result when it has one, and otherwise waits, or
 * stands in for it when there is a rule for that. A result starts the picture
 * afresh, unless the step's mask or a group's mixes the picture before it
 * back in (masks decision 7): then the result replaces the picture where it
 * stands.
 */
async function walkAiStep(
  walk: Walk,
  step: AiStep,
  key: string,
  context: WalkContext,
): Promise<void> {
  const { lookups, options } = context
  if (walk.pending.length > 0 && options.standIn === undefined) {
    walk.pending.push({ step, key })
    return
  }
  const mask = context.found.aiMasks.get(step.id)
  const result = await lookups.aiResultPath(key)
  if (result !== undefined) {
    if (mask === undefined && !walk.inSpan) {
      walk.base = { kind: 'file', path: result }
      walk.steps = []
      walk.stepIds = []
    } else {
      const replace = { kind: 'replace', path: result } as const
      walk.steps.push(
        mask === undefined ? replace : maskedStep(mask, step.id, replace),
      )
      walk.stepIds.push(step.id)
    }
    walk.applied.push(step)
    walk.appliedIdentity.push(
      mask === undefined ? step : keyedMasked(mask, [step]),
    )
    return
  }
  walk.pending.push({ step, key })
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

/** Notes what a picture of its own waits on, and passes its waiting AI steps on. */
function noteSubPlan(
  step: AppliedStep,
  inner: PipelinePlan,
  context: WalkContext,
): void {
  context.aiSteps.push(...inner.aiSteps)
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
    if (step.kind === MASKED_SPAN) {
      await walkSpan(walk, step, prefix, context)
      prefix.push(identityOf(found.identity, step))
      continue
    }
    const inner = found.subPlans.get(step.id)
    if (inner !== undefined) noteSubPlan(step, inner, context)
    if (step.kind === PipelineStepKind.Ai) {
      const key = await renderKey(baseKey, [...prefix, step])
      context.aiSteps.push({ stepId: step.id, key })
      await walkAiStep(walk, step, key, context)
      prefix.push(identityOf(found.identity, step))
      continue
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
  context: Omit<WalkContext, 'found' | 'waitingLayerIds' | 'aiSteps'>,
): Promise<{
  walk: Walk
  waitingLayerIds: Array<string>
  aiSteps: Array<PlannedAiStep>
}> {
  const walk = newWalk(base)
  const waitingLayerIds: Array<string> = []
  const aiSteps: Array<PlannedAiStep> = []
  await walkSteps(walk, usable, [], {
    ...context,
    found,
    waitingLayerIds,
    aiSteps,
  })
  return { walk, waitingLayerIds, aiSteps }
}
