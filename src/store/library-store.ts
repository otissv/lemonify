import { create } from 'zustand'

import type { SourceSummary } from '@/features/documents/document'
import { uploadSource } from '@/features/documents/upload-source'
import type { UploadProgress } from '@/features/documents/upload-source'
import { clearUnusedResults } from '@/features/render/render-functions'
import type { ResultUsage, ResultView } from '@/features/results/result'
import {
  deleteResult,
  getResultUsage,
  listResults,
} from '@/features/results/result-functions'
import {
  deleteSource,
  deleteSources,
  listSources,
} from '@/features/sources/source-functions'
import {
  cancelWorkflowRun,
  deleteWorkflowRun,
  listWorkflowRuns,
  runWorkflow,
} from '@/features/workflows/workflow-functions'
import { errorMessage } from '@/lib/error-message'
import type { DeletedSources } from '@/server/services/source-service'
import type { RunView } from '@/server/services/workflow-service'

export enum SourcesStatus {
  Idle = 'idle',
  Loading = 'loading',
  Ready = 'ready',
  Failed = 'failed',
}

const LOAD_FAILED = 'Your images could not be loaded.'
const RUN_FAILED = 'The run could not be started.'
const RUNS_FAILED = 'That could not be done.'

type Keyed<T> = Readonly<Record<string, T | undefined>>

interface LibraryStateData {
  /** The User's uploaded images, shared by every control that chooses one. */
  sources: ReadonlyArray<SourceSummary>
  status: SourcesStatus
  error: string | null
  /** Raised whenever what uses an image may have changed, here or elsewhere, so what shows an image's users asks again. */
  usageVersion: number
  /** Raised whenever what a library search finds may have changed: images were added, deleted or worked out for search by meaning (AI tools decision 80). */
  searchVersion: number
  /** Raised whenever images' captions may have changed: written by the model or edited here or elsewhere (AI tools decisions 88 and 89). */
  captionVersion: number
  /** Raised whenever the text read in images may have changed: read by the model, or read again in another script (AI tools decisions 93 and 95). */
  textVersion: number
  /** The AI results and exports kept for each document that has asked, by document id. */
  results: Keyed<ReadonlyArray<ResultView>>
  usage: ResultUsage | undefined
  /** Raised each time the results are read again, so what depends on them (the small step pictures) is asked for again. */
  resultsVersion: number
  /** The runs of each workflow that has asked, newest first, by workflow id. */
  runs: Keyed<ReadonlyArray<RunView>>
  /** Why the last thing done to a workflow's runs failed, by workflow id. */
  runErrors: Keyed<string>
}

interface LibraryStateActions {
  load: () => Promise<void>
  /** Reads the images again after a change made elsewhere, keeping the list on screen meanwhile; a tab that never read them does not. */
  refreshSources: () => Promise<void>
  /** Says that what uses the images may have changed (a document or workflow changed). */
  noteUsageChanged: () => void
  /** Says that what a search finds, and how many images wait to be worked out for it, may have changed. */
  noteSearchChanged: () => void
  /** Says that images' captions may have changed, and so what a search finds. */
  noteCaptionsChanged: () => void
  /** Says that the text read in images may have changed, and so what a search finds. */
  noteTextsChanged: () => void
  /** Uploads the image (see `uploadSource`), telling `onProgress` how much has gone; the same image uploaded twice is the same Source, so it is added to the list only once. */
  upload: (
    file: File,
    onProgress?: (progress: UploadProgress) => void,
  ) => Promise<SourceSummary>
  /** Deletes an image nothing uses, and takes it out of the list. */
  remove: (id: string) => Promise<void>
  /** Deletes each image it can, takes those out of the list, and says why each other one was refused. */
  removeMany: (ids: ReadonlyArray<string>) => Promise<DeletedSources>
  /** Reads the results of a document, and the space used. Throws when the server cannot be reached. */
  loadResults: (documentId: string) => Promise<void>
  /** Says the results changed, and reads again every list of results that has been read. */
  refreshResults: () => Promise<void>
  removeResult: (id: string) => Promise<void>
  /** Clears the AI results a document no longer uses; how many were removed. */
  clearUnusedResults: (documentId: string) => Promise<number>
  loadRuns: (workflowId: string) => Promise<void>
  /** Starts a run on the chosen input images, or all of them when none are given. */
  startRun: (
    workflowId: string,
    sourceIds?: ReadonlyArray<string>,
  ) => Promise<void>
  cancelRun: (workflowId: string, runId: string) => Promise<void>
  removeRun: (workflowId: string, runId: string) => Promise<void>
  /** Drops the results and runs held for a document or workflow that was deleted. */
  forgetLibrary: (id: string) => void
}

export type LibraryState = LibraryStateData & LibraryStateActions

export const INITIAL_LIBRARY_STATE: Readonly<LibraryStateData> = {
  sources: [],
  status: SourcesStatus.Idle,
  error: null,
  usageVersion: 0,
  searchVersion: 0,
  captionVersion: 0,
  textVersion: 0,
  results: {},
  usage: undefined,
  resultsVersion: 0,
  runs: {},
  runErrors: {},
}

function without<T>(
  record: Keyed<T>,
  id: string,
): Record<string, T | undefined> {
  const { [id]: _removed, ...rest } = record
  return rest
}

export const useLibraryStore = create<LibraryState>()((set, get) => {
  async function act(
    workflowId: string,
    action: () => Promise<unknown>,
    fallback: string,
  ): Promise<void> {
    set(({ runErrors }) => ({ runErrors: without(runErrors, workflowId) }))
    try {
      await action()
    } catch (caught) {
      set(({ runErrors }) => ({
        runErrors: {
          ...runErrors,
          [workflowId]: errorMessage(caught, fallback),
        },
      }))
    }
    await get().loadRuns(workflowId)
  }

  return {
    ...INITIAL_LIBRARY_STATE,
    load: async () => {
      if (get().status === SourcesStatus.Loading) return
      set({ status: SourcesStatus.Loading, error: null })
      try {
        set({ sources: await listSources(), status: SourcesStatus.Ready })
      } catch (caught) {
        set({
          status: SourcesStatus.Failed,
          error: errorMessage(caught, LOAD_FAILED),
        })
      }
    },
    refreshSources: async () => {
      if (get().status === SourcesStatus.Idle) return
      try {
        const sources = await listSources()
        set({ sources, status: SourcesStatus.Ready, error: null })
      } catch (caught) {
        set({ error: errorMessage(caught, LOAD_FAILED) })
      }
      get().noteUsageChanged()
      get().noteSearchChanged()
    },
    noteUsageChanged: () => {
      set(({ usageVersion }) => ({ usageVersion: usageVersion + 1 }))
    },
    noteSearchChanged: () => {
      set(({ searchVersion }) => ({ searchVersion: searchVersion + 1 }))
    },
    noteCaptionsChanged: () => {
      set(({ captionVersion }) => ({ captionVersion: captionVersion + 1 }))
      get().noteSearchChanged()
    },
    noteTextsChanged: () => {
      set(({ textVersion }) => ({ textVersion: textVersion + 1 }))
      get().noteSearchChanged()
    },
    upload: async (file, onProgress) => {
      const source = await uploadSource(file, onProgress)
      set(({ sources }) => ({
        sources: sources.some(({ id }) => id === source.id)
          ? sources
          : [source, ...sources],
      }))
      return source
    },
    remove: async (id) => {
      await deleteSource({ data: { id } })
      set(({ sources }) => ({
        sources: sources.filter((source) => source.id !== id),
      }))
    },
    removeMany: async (ids) => {
      const outcome = await deleteSources({ data: { ids: [...ids] } })
      const deleted = new Set(outcome.deleted)
      set(({ sources }) => ({
        sources: sources.filter((source) => !deleted.has(source.id)),
      }))
      return outcome
    },
    loadResults: async (documentId) => {
      const [found, usage] = await Promise.all([
        listResults({ data: { documentId } }),
        getResultUsage(),
      ])
      set(({ results }) => ({
        results: { ...results, [documentId]: found },
        usage,
      }))
    },
    refreshResults: async () => {
      set(({ resultsVersion }) => ({ resultsVersion: resultsVersion + 1 }))
      await Promise.all(
        Object.keys(get().results).map((documentId) =>
          get()
            .loadResults(documentId)
            .catch(() => undefined),
        ),
      )
    },
    removeResult: async (id) => {
      await deleteResult({ data: { id } })
      await get().refreshResults()
    },
    clearUnusedResults: async (documentId) => {
      const { removed } = await clearUnusedResults({ data: { documentId } })
      await get().refreshResults()
      return removed
    },
    loadRuns: async (workflowId) => {
      try {
        const runs = await listWorkflowRuns({ data: { workflowId } })
        set((state) => ({ runs: { ...state.runs, [workflowId]: runs } }))
      } catch (caught) {
        set(({ runErrors }) => ({
          runErrors: {
            ...runErrors,
            [workflowId]: errorMessage(caught, RUNS_FAILED),
          },
        }))
      }
    },
    startRun: (workflowId, sourceIds) =>
      act(
        workflowId,
        () =>
          runWorkflow({
            data:
              sourceIds === undefined
                ? { id: workflowId }
                : { id: workflowId, sourceIds: [...sourceIds] },
          }),
        RUN_FAILED,
      ),
    cancelRun: (workflowId, runId) =>
      act(
        workflowId,
        () => cancelWorkflowRun({ data: { id: runId } }),
        RUNS_FAILED,
      ),
    removeRun: (workflowId, runId) =>
      act(
        workflowId,
        () => deleteWorkflowRun({ data: { id: runId } }),
        RUNS_FAILED,
      ),
    forgetLibrary: (id) => {
      set((state) => ({
        results: without(state.results, id),
        runs: without(state.runs, id),
        runErrors: without(state.runErrors, id),
      }))
    },
  }
})

/** The file name of a Source, or a placeholder while the list is loading or the Source is gone. */
export function sourceFileName(
  sources: ReadonlyArray<SourceSummary>,
  id: string,
): string {
  return sources.find((source) => source.id === id)?.fileName ?? 'Unknown image'
}
