import type { DocumentView } from '@/features/documents/document'
import type { SourceSummary } from '@/features/documents/document'
import { isContainerStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import type { ResultView } from '@/features/results/result'
import type { WorkflowView } from '@/features/workflows/workflow-view'

import type { AgentJob, AgentRun } from '../services/agent-work-service.ts'

/** The most characters of steps an answer holds in full; past it an agent gets their outline and asks about one step at a time. */
export const MOST_STEP_CHARACTERS = 40_000

const OUTLINED =
  'These steps are only outlined, because all of them would be too long to read. Ask again with a stepId for one in full.'

/** What an agent needs to know of a library image. */
export function imageFacts({ id, fileName, width, height }: SourceSummary) {
  return { id, fileName, width, height }
}

type StepOutline = {
  id: string
  kind: string
  name?: string
  tool?: string
  enabled: boolean
  steps?: StepOutline[]
}

function outlineOf(step: PipelineStep): StepOutline {
  const { id, kind, name, enabled } = step
  const outline: StepOutline = { id, kind, enabled }
  if (name !== undefined) outline.name = name
  if ('op' in step) outline.tool = step.op
  if ('tool' in step) outline.tool = step.tool
  if (isContainerStep(step)) {
    outline.steps = []
    for (const child of step.steps) outline.steps.push(outlineOf(child))
  }
  return outline
}

function stepFacts(steps: ReadonlyArray<PipelineStep>) {
  if (JSON.stringify(steps).length <= MOST_STEP_CHARACTERS) return { steps }
  const outlines: StepOutline[] = []
  for (const step of steps) outlines.push(outlineOf(step))
  return { steps: outlines, note: OUTLINED }
}

/** A document without what only the editor uses, such as its Edit history. */
export function documentFacts(view: DocumentView) {
  const { id, name, revision, pipeline, used, canUndo, canRedo } = view
  const images: Array<ReturnType<typeof imageFacts>> = []
  for (const source of view.sources) images.push(imageFacts(source))
  return {
    id,
    name,
    revision,
    canvas: pipeline.canvas,
    ...stepFacts(pipeline.steps),
    images,
    used,
    canUndo,
    canRedo,
  }
}

export function workflowFacts(view: WorkflowView) {
  const { id, name, revision, pipeline, used, canUndo, canRedo } = view
  return {
    id,
    name,
    revision,
    canvasSize: view.canvasSize,
    canvas: pipeline.canvas,
    ...stepFacts(pipeline.steps),
    imageIds: view.inputs,
    output: view.output,
    used,
    canUndo,
    canRedo,
  }
}

/** Where a person who is signed in downloads a result; the agent looks at it with look_at. */
export function downloadLink(siteUrl: string, resultId: string): string {
  return new URL(
    `/api/v1/results/${encodeURIComponent(resultId)}/file`,
    siteUrl,
  ).href
}

function resultFacts({ id, fileName, mediaType, bytes }: ResultView) {
  return { id, fileName, mediaType, bytes }
}

export function jobFacts({ result, ...job }: AgentJob, siteUrl: string) {
  if (result === undefined) return job
  return {
    ...job,
    result: {
      ...resultFacts(result),
      download: downloadLink(siteUrl, result.id),
    },
  }
}

export function runFacts({ run, outputs }: AgentRun, siteUrl: string) {
  const { id, number, workflowId, state, progress, errors, jobs } = run
  const made: unknown[] = []
  for (const { source, images } of outputs) {
    for (const { resultId, fileName } of images) {
      const download = downloadLink(siteUrl, resultId)
      made.push({ imageId: source.id, resultId, fileName, download })
    }
  }
  const { total, done, failed } = jobs
  return {
    id,
    number,
    workflowId,
    state,
    progress,
    errors,
    jobs: { total, done, failed },
    results: made,
  }
}
