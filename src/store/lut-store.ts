import { create } from 'zustand'

import {
  deleteLuts,
  listLuts,
  listStandardCategories,
  listStandardLuts,
} from '@/features/luts/lut-functions'
import type { LutSummary } from '@/features/luts/lut.schema'
import type { LutCategory } from '@/features/luts/standard-catalogue'
import { uploadLut } from '@/features/luts/upload-lut'
import { errorMessage } from '@/lib/error-message'
import type { DeletedLuts } from '@/server/services/lut-service'
import { UploadState } from '@/store/upload-store'
import type { UploadItem } from '@/store/upload-store'

export enum LutsStatus {
  Idle = 'idle',
  Loading = 'loading',
  Ready = 'ready',
  Failed = 'failed',
}

const LOAD_FAILED = 'Your LUTs could not be loaded.'
const IMPORT_FAILED = 'The LUT could not be imported.'

interface LutStateData {
  /** The User's library LUTs, newest first. */
  luts: ReadonlyArray<LutSummary>
  /** The standard LUTs, by category and name; they never change while the app runs. */
  standard: ReadonlyArray<LutSummary>
  /** The categories the standard LUTs are filed under; they never change either. */
  categories: ReadonlyArray<LutCategory>
  status: LutsStatus
  error: string | null
  /** The files being imported and how each went. */
  imports: ReadonlyArray<UploadItem>
}

interface LutStateActions {
  load: () => Promise<void>
  /** Reads the standard LUTs, once, for a step's picker and names. */
  loadStandard: () => Promise<void>
  /** Reads the standard LUTs' categories, once. */
  loadCategories: () => Promise<void>
  /** Reads the LUTs again after a change; a tab that never read them does not. */
  refresh: () => Promise<void>
  /** Imports each file in turn; a file that is refused keeps its reason and never stops the rest. */
  importFiles: (files: ReadonlyArray<File>) => Promise<void>
  clearFinishedImports: () => void
  /** Deletes each LUT it can, takes those out of the list, and says why each other one was refused. */
  removeMany: (ids: ReadonlyArray<string>) => Promise<DeletedLuts>
}

export type LutState = LutStateData & LutStateActions

export const INITIAL_LUT_STATE: Readonly<LutStateData> = {
  luts: [],
  standard: [],
  categories: [],
  status: LutsStatus.Idle,
  error: null,
  imports: [],
}

/** Reads of the same thing that overlap share one request. */
function once<T>(read: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined
  return async () => {
    try {
      pending ??= read()
      return await pending
    } finally {
      pending = undefined
    }
  }
}

export const useLutStore = create<LutState>()((set, get) => {
  const readStandard = once(() => listStandardLuts())
  const readCategories = once(() => listStandardCategories())

  async function read(): Promise<void> {
    try {
      set({ luts: await listLuts(), status: LutsStatus.Ready, error: null })
    } catch (caught) {
      set(({ status }) => ({
        status: status === LutsStatus.Ready ? status : LutsStatus.Failed,
        error: errorMessage(caught, LOAD_FAILED),
      }))
    }
  }

  function note(key: string, change: Partial<UploadItem>): void {
    set(({ imports }) => ({
      imports: imports.map((item) =>
        item.key === key ? { ...item, ...change } : item,
      ),
    }))
  }

  async function importOne(key: string, file: File): Promise<void> {
    note(key, { state: UploadState.Uploading })
    try {
      const lut = await uploadLut(file)
      set(({ luts }) => ({
        luts:
          lut.category !== null || luts.some(({ id }) => id === lut.id)
            ? luts
            : [lut, ...luts],
      }))
      note(key, { state: UploadState.Done })
    } catch (caught) {
      note(key, {
        state: UploadState.Failed,
        error: errorMessage(caught, IMPORT_FAILED),
      })
    }
  }

  return {
    ...INITIAL_LUT_STATE,
    load: async () => {
      const { status } = get()
      if (status === LutsStatus.Loading || status === LutsStatus.Ready) return
      set({ status: LutsStatus.Loading, error: null })
      await read()
    },
    loadStandard: async () => {
      if (get().standard.length > 0) return
      try {
        set({ standard: await readStandard() })
      } catch (caught) {
        set({ error: errorMessage(caught, LOAD_FAILED) })
      }
    },
    loadCategories: async () => {
      if (get().categories.length > 0) return
      try {
        set({ categories: await readCategories() })
      } catch (caught) {
        set({ error: errorMessage(caught, LOAD_FAILED) })
      }
    },
    refresh: async () => {
      if (get().status === LutsStatus.Idle) return
      await read()
    },
    importFiles: async (files) => {
      const queued = files.map((file) => ({ key: crypto.randomUUID(), file }))
      set(({ imports }) => ({
        imports: [
          ...imports,
          ...queued.map(({ key, file }) => ({
            key,
            fileName: file.name,
            state: UploadState.Waiting,
          })),
        ],
      }))
      for (const { key, file } of queued) await importOne(key, file)
    },
    clearFinishedImports: () => {
      set(({ imports }) => ({
        imports: imports.filter(
          ({ state }) =>
            state === UploadState.Waiting || state === UploadState.Uploading,
        ),
      }))
    },
    removeMany: async (ids) => {
      const outcome = await deleteLuts({ data: { ids: [...ids] } })
      const deleted = new Set(outcome.deleted)
      set(({ luts }) => ({ luts: luts.filter(({ id }) => !deleted.has(id)) }))
      return outcome
    },
  }
})
