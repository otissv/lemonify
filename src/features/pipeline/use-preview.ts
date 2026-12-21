import { useEffect, useMemo } from 'react'

import type { DocumentView, SourceSummary } from '@/features/documents/document'
import { refreshPreview } from '@/features/documents/document-render-sync'
import type { StepProblem } from '@/features/documents/document-render'
import { shownPipeline } from '@/features/pipeline/pipeline-session'
import {
  previewImageUrl,
  sourceImageUrl,
} from '@/features/documents/image-urls'
import { originalSourceId } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { StepViewPart, stepViewOf } from '@/features/overlay/step-view'
import type { StepView } from '@/features/overlay/step-view'
import { usePendingEditsStore } from '@/store/pending-edits-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'
import { PreviewStatus } from '@/features/documents/document-render'
import type {
  BrowserPlanned,
  DocumentPreview,
  EnginePreview,
  PictureSize,
} from '@/features/documents/document-render'
import { PictureSourceKind } from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { useEngineStatus } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'

/** How long edits settle before the preview is asked for, so a burst of changes renders once. */
export const PREVIEW_DELAY_MS = 120

export interface PipelinePreview {
  document: DocumentView
  pipeline: Pipeline
  /** The image of the first pixel layer that is on: the document's original. Undefined when there is none. */
  source: SourceSummary | undefined
  /** The rendered picture: the server's preview, or the browser engine's frame while an engine draws the canvas. Undefined until the first is ready. */
  picture: PictureSource | undefined
  /** The rendered picture's size in its own pixels, which the preview may have shrunk to be shown. Undefined until the first render is ready. */
  size: PictureSize | undefined
  /** The step picture the rendered picture is, or undefined when it is the whole document. */
  view: StepView | undefined
  /** The original image, as opened, before any edit. */
  originalUrl: string | undefined
  status: PreviewStatus
  error: string | undefined
  /** Enabled AI steps that still need running. */
  pending: ReadonlyArray<string>
  /** Document layers and workflow layers waiting for an AI step in what they use. */
  waitingLayers: ReadonlyArray<string>
  /** Portrait focus steps whose depth was worked out from another picture (AI tools decision 30). */
  outOfDateDepths: ReadonlyArray<string>
  /** Steps left out of the picture, with why. */
  problems: ReadonlyArray<StepProblem>
}

/** The image of the first pixel layer that is on, as far as the document's images are known. */
export function activeSource(
  pipeline: Pipeline,
  sources: ReadonlyArray<SourceSummary>,
): SourceSummary | undefined {
  const id = originalSourceId(pipeline)
  return sources.find((source) => source.id === id)
}

/**
 * Keeps the document's preview up to date: asks the server for it shortly
 * after the server has confirmed the latest change, and again when the
 * selected step changes to or from one a tool draws on, since the canvas then
 * shows the picture before that step, and when a document or workflow its
 * layers use changed. Every document has a canvas, so every
 * document has a picture to render.
 */
export function usePreviewLoading(documentId: string, enabled: boolean): void {
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const part = useUiStore((state) => state.stepViews[documentId])
  const settled = session !== undefined && session.pending.length === 0
  const revision = session?.confirmed.revision
  const pictureVersion = usePipelineStore(
    (state) => state.pictureVersions[documentId],
  )
  const viewed =
    session === undefined
      ? undefined
      : stepViewOf(
          selectedId,
          session.confirmed.pipeline,
          part ?? StepViewPart.Tool,
        )
  const viewedId = viewed?.stepId
  const viewedPart = viewed?.part

  // biome-ignore lint/correctness/useExhaustiveDependencies: the revision and a change to what layers use are what make the preview ask again
  useEffect(() => {
    if (!enabled || !settled) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void refreshPreview(documentId, controller.signal)
    }, PREVIEW_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    documentId,
    enabled,
    settled,
    revision,
    pictureVersion,
    viewedId,
    viewedPart,
  ])
}

type Rendered = Pick<
  PipelinePreview,
  | 'picture'
  | 'size'
  | 'view'
  | 'status'
  | 'error'
  | 'pending'
  | 'waitingLayers'
  | 'outOfDateDepths'
  | 'problems'
>

/** The server's preview, while the server previews draw the canvas (decision 13 of the browser preview to-do). */
function serverRendered(
  documentId: string,
  current: DocumentPreview | undefined,
): Rendered {
  return {
    picture:
      current?.key === undefined
        ? undefined
        : {
            kind: PictureSourceKind.Url,
            url: previewImageUrl(documentId, current.key),
          },
    size: current?.size,
    view: current?.view,
    status: current?.status ?? PreviewStatus.Rendering,
    error: current?.error,
    pending: current?.pendingStepIds ?? [],
    waitingLayers: current?.waitingLayerIds ?? [],
    outOfDateDepths: current?.outOfDateDepthIds ?? [],
    problems: current?.problems ?? [],
  }
}

/** The browser engine's frame as the page lays it out, which stays the same while only what its tiles show changes (decision 41), and what the browser's plan says the pipeline waits for (section 4 of the browser preview to-do). */
function engineRendered(
  documentId: string,
  engine: EnginePreview | undefined,
  planned: BrowserPlanned | undefined,
): Rendered {
  const shown = engine?.shown
  return {
    picture:
      shown === undefined
        ? undefined
        : { kind: PictureSourceKind.Frame, of: documentId, shown },
    size: shown?.size,
    view: shown?.view,
    status: engine?.status ?? PreviewStatus.Rendering,
    error: engine?.error,
    pending: planned?.pendingStepIds ?? [],
    waitingLayers: planned?.waitingLayerIds ?? [],
    outOfDateDepths: planned?.outOfDateDepthIds ?? [],
    problems: planned?.problems ?? [],
  }
}

/** What a document looks like after its pipeline, as whatever draws the canvas made it, with a name being saved shown in place of the saved one. Undefined until the document has loaded. */
export function usePreview(documentId: string): PipelinePreview | undefined {
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  const current = usePipelineStore((state) => state.previews[documentId])
  const engine = useBrowserPictureStore(
    (state) => state.enginePreviews[documentId],
  )
  const planned = useBrowserPictureStore(
    (state) => state.browserPlans[documentId],
  )
  const status = useEngineStatus()
  const byServer = status === EngineStatus.Server
  const pendingName = usePendingEditsStore((state) => state.names[documentId])

  return useMemo(() => {
    if (!session) return undefined
    const pipeline = shownPipeline(session)
    const source = activeSource(pipeline, session.confirmed.sources)
    const original =
      source === undefined ? undefined : sourceImageUrl(source.id)
    const rendered = byServer
      ? serverRendered(documentId, current)
      : engineRendered(documentId, engine, planned)
    return {
      document:
        pendingName === undefined
          ? session.confirmed
          : { ...session.confirmed, name: pendingName },
      pipeline,
      source,
      originalUrl: original,
      ...rendered,
    }
  }, [session, current, engine, planned, byServer, documentId, pendingName])
}
