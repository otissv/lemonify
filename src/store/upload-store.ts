import { create } from 'zustand'

import { errorMessage } from '@/lib/error-message'
import type { SendFile } from '@/features/api/send-file'

const NOT_AN_IMAGE = 'Only images can be uploaded.'
const IMAGE_TYPE_PREFIX = 'image/'
const WHOLE = 100

export enum UploadState {
  Waiting = 'waiting',
  Uploading = 'uploading',
  Done = 'done',
  Failed = 'failed',
}

export type UploadItem = {
  key: string
  fileName: string
  state: UploadState
  /** How much of the file has gone, in whole percent; only once it is uploading. */
  percent?: number
  /** Why it failed; only for a failed upload. */
  error?: string
}

interface UploadStateData {
  /** This tab's uploads of one kind of file, oldest first; kept while the person moves between pages. */
  items: ReadonlyArray<UploadItem>
  /** The upload after which the next one starts, so they go one at a time. */
  queue: Promise<void>
}

interface UploadStateActions {
  /** Queues the files; each is sent with `upload` after the ones before it, and one that cannot be right is refused at once. */
  add: (files: ReadonlyArray<File>, upload: SendFile<unknown>) => void
  /** Takes the uploads that finished, well or not, off the list. */
  clearFinished: () => void
}

export type UploadStoreState = UploadStateData & UploadStateActions

export const INITIAL_UPLOAD_STATE: Readonly<UploadStateData> = {
  items: [],
  queue: Promise.resolve(),
}

function isFinished(item: UploadItem): boolean {
  return item.state === UploadState.Done || item.state === UploadState.Failed
}

function percentOf(loaded: number, total: number): number {
  if (total <= 0) return 0
  return Math.min(WHOLE, Math.floor((loaded / total) * WHOLE))
}

type UploadStoreOptions = {
  /** What to say when an upload fails without a reason. */
  failed: string
  /** Why a file is not even sent, if there is a reason. */
  refuse?: (file: File) => string | undefined
}

/**
 * Sends chosen or dropped files to the server one at a time, so a large batch
 * never floods it, and keeps how each one went. The server checks every file.
 */
function createUploadStore({
  failed,
  refuse = () => undefined,
}: UploadStoreOptions) {
  return create<UploadStoreState>()((set, get) => {
    function update(key: string, change: Partial<UploadItem>): void {
      set(({ items }) => ({
        items: items.map((item) =>
          item.key === key ? { ...item, ...change } : item,
        ),
      }))
    }

    async function send(
      file: File,
      key: string,
      upload: SendFile<unknown>,
    ): Promise<void> {
      update(key, { state: UploadState.Uploading, percent: 0 })
      try {
        await upload(file, ({ loaded, total }) => {
          update(key, { percent: percentOf(loaded, total) })
        })
        update(key, { state: UploadState.Done, percent: WHOLE })
      } catch (caught) {
        update(key, {
          state: UploadState.Failed,
          error: errorMessage(caught, failed),
        })
      }
    }

    return {
      ...INITIAL_UPLOAD_STATE,
      add: (files, upload) => {
        const added: UploadItem[] = []
        let queue = get().queue
        for (const file of files) {
          const key = crypto.randomUUID()
          const error = refuse(file)
          if (error !== undefined) {
            const state = UploadState.Failed
            added.push({ key, fileName: file.name, state, error })
            continue
          }
          added.push({ key, fileName: file.name, state: UploadState.Waiting })
          queue = queue.then(() => send(file, key, upload))
        }
        set(({ items }) => ({ items: [...items, ...added], queue }))
      },
      clearFinished: () => {
        set(({ items }) => ({
          items: items.filter((item) => !isFinished(item)),
        }))
      },
    }
  })
}

/** Images on their way to the library. */
export const useUploadStore = createUploadStore({
  failed: 'The image could not be uploaded.',
  refuse: ({ type }) =>
    type.startsWith(IMAGE_TYPE_PREFIX) ? undefined : NOT_AN_IMAGE,
})

/** LUTs being imported. */
export const useLutImportStore = createUploadStore({
  failed: 'The LUT could not be imported.',
})
