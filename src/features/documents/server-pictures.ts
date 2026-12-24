import { notifyManager, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  FetchQueryOptions,
  Query,
  QueryClient,
  QueryKey,
} from '@tanstack/react-query'
import { useCallback, useEffect, useSyncExternalStore } from 'react'

import { PreviewStatus } from '@/features/documents/document-render'
import { waitForJob } from '@/features/jobs/follow-job'
import type { JobView } from '@/features/jobs/job-view'
import { errorMessage } from '@/lib/error-message'
import { readAgain, readQueryAgain } from '@/lib/read-again'
import { JobState } from '@/server/jobs/job-types'
import type { JobResult } from '@/server/jobs/job-types'

const PICTURES = 'pictures'
export const PICTURE_FAILED = 'The picture could not be made.'

/** What the server makes of a document or workflow. One query holds each, so the last one made stays while the next is made or fails. */
export const ServerPictureKind = {
  /** The picture the document's canvas shows while no engine draws it. */
  Preview: 'preview',
  /** The large picture of one node of a workflow's diagram. */
  Node: 'node',
  /** The small pictures of the steps, and pictures as tiles the engine draws small ones on. */
  Thumbnails: 'thumbnails',
  /** The picture the engine draws the canvas on, as tiles. */
  Tiles: 'tiles',
} as const

export type ServerPictureKind =
  (typeof ServerPictureKind)[keyof typeof ServerPictureKind]

export function serverPictureKey(kind: ServerPictureKind, id: string) {
  return [PICTURES, kind, id] as const
}

/** A picture that failed fails again until something changes, so it is not tried twice. What was made is small, the addresses of pictures, and is read without an observer, so it is kept until its document is deleted. */
export function setServerPictureDefaults(client: QueryClient): void {
  client.setQueryDefaults([PICTURES], {
    gcTime: Infinity,
    networkMode: 'always',
    retry: false,
  })
}

/** Waits until something else is asked for in place of this. */
function untilReplaced(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    })
  })
}

/** Lets a burst of changes settle, so one picture is asked for after it. */
export function settled(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const timer = setTimeout(resolve, milliseconds)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

/**
 * What a Job made. A Job the server cancelled was replaced by a request for
 * another picture, so this waits for the one that comes in its place rather
 * than ask again, which would cancel that one: another tab may have asked.
 */
export async function madeByJob(
  queue: () => Promise<JobView>,
  signal: AbortSignal,
): Promise<JobResult | null> {
  const queued = await queue()
  const ended = await waitForJob(queued.id, signal)
  if (ended === undefined || ended.state === JobState.Cancelled) {
    return untilReplaced(signal)
  }
  if (ended.state !== JobState.Done) {
    throw new Error(ended.error ?? PICTURE_FAILED)
  }
  return ended.result
}

export type Made<TData> = {
  data: TData | undefined
  status: PreviewStatus
  error: string | undefined
}

/** What the server last made, and whether it is up to date. It reads the query cache itself and asks for nothing: parts of the canvas that are drawn on every move of the pen use it, so it makes no observer. */
export function useServerMade<TData>(
  kind: ServerPictureKind,
  id: string,
): Made<TData> {
  const client = useQueryClient()
  const subscribe = useCallback(
    (told: () => void) => {
      const toldOnce = notifyManager.batchCalls(told)
      return client.getQueryCache().subscribe(({ query: { queryKey } }) => {
        const [pictures, madeKind, madeId] = queryKey
        if (pictures === PICTURES && madeKind === kind && madeId === id) {
          toldOnce()
        }
      })
    },
    [client, kind, id],
  )
  const read = useCallback(
    () => client.getQueryState<TData>(serverPictureKey(kind, id)),
    [client, kind, id],
  )
  const made = useSyncExternalStore(subscribe, read, read)
  const data = made?.data
  const error = made?.error ?? null
  if (made !== undefined && made.fetchStatus !== 'idle') {
    return { data, status: PreviewStatus.Rendering, error: undefined }
  }
  if (error !== null) {
    return {
      data,
      status: PreviewStatus.Failed,
      error: errorMessage(error, PICTURE_FAILED),
    }
  }
  const status =
    data === undefined ? PreviewStatus.Rendering : PreviewStatus.Ready
  return { data, status, error: undefined }
}

/**
 * Keeps what the server makes up to date while `enabled`: asks for it when
 * this begins, and again each time `madeOf` changes, in place of what was
 * asked for before.
 */
export function useKeptMade<TData, TKey extends QueryKey>(
  options: FetchQueryOptions<TData, Error, TData, TKey>,
  { enabled, madeOf }: { enabled: boolean; madeOf: string },
): void {
  const client = useQueryClient()
  const { queryKey } = options
  const key = JSON.stringify(queryKey)
  useQuery({ ...options, enabled, notifyOnChangeProps: [] })

  // biome-ignore lint/correctness/useExhaustiveDependencies: what it is made of is what makes it ask again, with the options of then
  useEffect(() => {
    const stopUnlessWanted = (): void => {
      const query = client.getQueryCache().find({ queryKey, exact: true })
      if (query?.isActive() !== true) void query?.cancel({ revert: true })
    }
    if (!enabled) {
      stopUnlessWanted()
      return
    }
    void readAgain(client, options)
    return stopUnlessWanted
  }, [client, key, enabled, madeOf])
}

/** Asks again for those pictures that are being kept up to date. */
function makeAgain(
  client: QueryClient,
  isOutOfDate: (kind: unknown, id: unknown) => boolean,
): void {
  const queries: Query[] = client.getQueryCache().findAll({
    queryKey: [PICTURES],
    type: 'active',
    predicate: ({ queryKey }) => isOutOfDate(queryKey[1], queryKey[2]),
  })
  for (const query of queries) void readQueryAgain(query)
}

/** Something the layers of a document or workflow use changed, at any depth, so its pictures are out of date. */
export function usedPictureChanged(client: QueryClient, id: string): void {
  makeAgain(client, (_kind, ownerId) => ownerId === id)
}

/** AI results were made or deleted, so small pictures may have something else to show. */
export function madeResultsChanged(client: QueryClient): void {
  makeAgain(client, (kind) => kind === ServerPictureKind.Thumbnails)
}

/** Drops what was made of a document or workflow that is gone. */
export function forgetServerPictures(client: QueryClient, id: string): void {
  client.removeQueries({
    queryKey: [PICTURES],
    predicate: ({ queryKey }) => queryKey[2] === id,
  })
}
