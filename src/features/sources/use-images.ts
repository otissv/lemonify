import { useMutationState, useQueries } from '@tanstack/react-query'
import type { Mutation, UseQueryResult } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'

import type { SourceSummary } from '@/features/documents/document'
import type { ImageSelection } from '@/features/sources/image-requests'
import {
  DELETE_IMAGES_KEY,
  imageQuery,
} from '@/features/sources/images-queries'

/** What an image is called while it is being asked for, or once it is gone. */
export const UNKNOWN_IMAGE = 'Unknown image'

type ImagesById = Readonly<Record<string, SourceSummary | undefined>>

function byId(
  results: ReadonlyArray<UseQueryResult<SourceSummary | null>>,
): ImagesById {
  const images: Record<string, SourceSummary> = {}
  for (const { data } of results) {
    if (data !== undefined && data !== null) images[data.id] = data
  }
  return images
}

/** Library images by id; one not known yet, or gone, is missing. */
export function useImages(ids: ReadonlyArray<string>): ImagesById {
  const queries = useMemo(() => [...new Set(ids)].map(imageQuery), [ids])
  return useQueries({ queries, combine: byId })
}

/** A function that gives the file name of each of the images. */
export function useImageNames(
  ids: ReadonlyArray<string>,
): (id: string) => string {
  const images = useImages(ids)
  return useCallback((id) => images[id]?.fileName ?? UNKNOWN_IMAGE, [images])
}

function namedIn({
  state: { variables },
}: Mutation<unknown, Error, ImageSelection>): ReadonlyArray<string> {
  return variables !== undefined && 'ids' in variables ? variables.ids : []
}

/** The images this tab is deleting: gone from the lists, but any the server keeps comes back. */
export function useImagesLeaving(): ReadonlyArray<string> {
  const deletes = useMutationState({
    filters: { mutationKey: DELETE_IMAGES_KEY, status: 'pending' },
    select: namedIn,
  })
  return useMemo(() => deletes.flat(), [deletes])
}
