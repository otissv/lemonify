import type { Mock } from 'vitest'

import type { AiCatalogues } from '@/features/ai/ai-defaults'
import {
  AiOutput,
  AiToolId,
  DeblurBlur,
  WorkerPool,
} from '@/features/ai/ai-tools'
import type { AiToolSummary } from '@/features/ai/ai-tools'
import type {
  DocumentSummary,
  DocumentView,
  SourceSummary,
} from '@/features/documents/document'
import type { Page } from '@/features/lists/list-query'
import { planChange } from '@/features/pipeline/document-change'
import type {
  DocumentChange,
  HistoryPatch,
} from '@/features/pipeline/document-change'
import {
  EMPTY_EDIT_HISTORY,
  canRedoIn,
  canUndoIn,
  recordedIn,
} from '@/features/pipeline/edit-history'
import { pipelineOf } from '@/test/pipelines'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/server/services/job-service'
import { usePipelineStore } from '@/store/pipeline-store'

export const DOCUMENT_ID = '6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b11'

export const AI_TOOLS_OFFERED: ReadonlyArray<AiToolSummary> = [
  {
    id: AiToolId.Upscale,
    label: 'Upscale',
    pool: WorkerPool.Gpu,
    output: AiOutput.Image,
  },
]

export const AI_CATALOGUES: AiCatalogues = [
  {
    tool: AiToolId.Upscale,
    catalogue: {
      tool: AiToolId.Upscale,
      defaultModel: 'siax',
      models: [
        {
          name: 'siax',
          category: 'upscale',
          description: 'NMKD Siax',
          scales: [2, 3, 4],
          noise: null,
        },
        {
          name: 'waifu',
          category: 'upscale',
          description: 'Waifu2x CUnet',
          scales: [2, 4, 8],
          noise: [-1, 0, 1, 2, 3],
        },
      ],
    },
  },
  {
    tool: AiToolId.FaceRestore,
    catalogue: {
      tool: AiToolId.FaceRestore,
      defaultModel: 'restoreformer-pp',
      models: [{ name: 'restoreformer-pp', description: 'RestoreFormer++' }],
    },
  },
  {
    tool: AiToolId.Colourise,
    catalogue: {
      tool: AiToolId.Colourise,
      defaultModel: 'ddcolor-large',
      models: [{ name: 'ddcolor-large', description: 'DDColor large' }],
    },
  },
  {
    tool: AiToolId.Deblur,
    catalogue: {
      tool: AiToolId.Deblur,
      defaultBlur: DeblurBlur.Motion,
      models: [
        {
          name: 'restormer-motion',
          description: 'Restormer motion',
          blur: DeblurBlur.Motion,
        },
        {
          name: 'restormer-defocus',
          description: 'Restormer defocus',
          blur: DeblurBlur.Focus,
        },
      ],
    },
  },
  {
    tool: AiToolId.LowLight,
    catalogue: {
      tool: AiToolId.LowLight,
      defaultModel: 'cidnet-generalization',
      models: [{ name: 'cidnet-generalization', description: 'HVI-CIDNet' }],
    },
  },
]

/** The layer every document starts with, which sets its canvas, with an id that stays the same between calls. */
export function baseLayer(sourceId: string): PixelLayerStep {
  return {
    ...createPixelLayerStep(sourceId),
    id: '00000000-0000-4000-8000-0000000000aa',
  }
}

/** A row of the list of documents. */
export function documentRow(id: string, name: string): DocumentSummary {
  return {
    id,
    name,
    source: null,
    revision: 0,
    detailsRevision: 0,
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

/** A page of the list of documents, with none before or after it. */
export function documentPage(
  ...items: DocumentSummary[]
): Page<DocumentSummary> {
  return { items, next: null, previous: null }
}

export function documentView(
  steps: ReadonlyArray<PipelineStep> = [],
  id: string = DOCUMENT_ID,
  name = 'one.png',
): DocumentView & { source: SourceSummary } {
  const source = {
    id: `source-${id}`,
    fileName: name,
    mediaType: 'image/png',
    bytes: 100,
    width: 10,
    height: 10,
  }
  return {
    id,
    name,
    source,
    sources: [source],
    pipeline: pipelineOf(baseLayer(source.id), ...steps),
    revision: 0,
    detailsRevision: 0,
    used: [],
    canUndo: false,
    canRedo: false,
    history: EMPTY_EDIT_HISTORY,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

/** The Edit history entry the server records for adding `step` at `index` of the top of the pipeline. */
export function addedStepEntry(
  step: PipelineStep,
  index: number,
): HistoryPatch {
  return {
    forward: { type: 'add-step', step, index },
    inverse: { type: 'remove-step', stepId: step.id },
  }
}

/** A document's Edit history around its cursor and what it says it can do, nearest entries first. */
export function withHistory(
  undo: ReadonlyArray<HistoryPatch> = [],
  redo: ReadonlyArray<HistoryPatch> = [],
): Pick<DocumentView, 'canUndo' | 'canRedo' | 'history'> {
  const history = { ...EMPTY_EDIT_HISTORY, undo, redo }
  return {
    canUndo: canUndoIn(history),
    canRedo: canRedoIn(history),
    history,
  }
}

/** Puts a document in the editor as if the server had just sent it. */
export function loadDocumentIntoEditor(view: DocumentView): void {
  usePipelineStore.getState().confirmDocument(view, true)
}

/**
 * Makes `changeDocument` behave like the server: it applies the change to the
 * document it holds, records it in the Edit history unless it changes nothing,
 * and answers with the new revision.
 */
export function echoChanges(changeDocument: Mock, start: DocumentView): void {
  let current = start
  changeDocument.mockImplementation(
    (_id: string, { change }: { change: DocumentChange }) => {
      const planned = planChange(current.pipeline, change)
      if (planned === null) return Promise.resolve(current)
      const history = recordedIn(current.history, planned.patch)
      current = {
        ...current,
        pipeline: planned.pipeline,
        revision: current.revision + 1,
        canUndo: canUndoIn(history),
        canRedo: false,
        history,
      }
      return Promise.resolve(current)
    },
  )
}

/** A finished preview job, for tests that need the picture to be shown. */
export function previewJob(key = 'preview-key'): JobView {
  return {
    id: 'preview-job',
    kind: JobKind.Preview,
    state: JobState.Done,
    progress: 1,
    ranOnCpu: false,
    result: {
      kind: JobKind.Preview,
      key,
      width: 10,
      height: 10,
      pendingStepIds: [],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [],
    },
    error: null,
    documentId: DOCUMENT_ID,
    workflowRunId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}
