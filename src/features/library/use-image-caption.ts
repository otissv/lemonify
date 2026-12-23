import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import type { CaptionView } from '@/features/sources/caption'
import {
  imageCaptionQuery,
  writeCaptionOptions,
} from '@/features/sources/images-queries'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The caption could not be read.'
const SAVE_FAILED = 'The caption could not be saved.'
const NO_IMAGE = 'Choose one image to write its caption.'
const NO_ID = ''

export type ImageCaptionState =
  | { state: 'loading' }
  | { state: 'ready'; caption: CaptionView }
  | { state: 'failed'; error: string }

export type ImageCaption = {
  caption: ImageCaptionState
  /** Keeps the person's caption; resolves to why it was refused, or null once it is kept. */
  save: (text: string) => Promise<string | null>
}

/** An image's caption (AI tools decisions 88 and 89). With no image it reads nothing and stays loading. */
export function useImageCaption(sourceId: string | undefined): ImageCaption {
  const id = sourceId ?? NO_ID
  const { data, error } = useQuery({
    ...imageCaptionQuery(id),
    enabled: sourceId !== undefined,
  })
  const { mutateAsync } = useMutation(writeCaptionOptions(useQueryClient(), id))

  const save = useCallback(
    async (text: string): Promise<string | null> => {
      if (sourceId === undefined) return NO_IMAGE
      try {
        await mutateAsync(text)
        return null
      } catch (caught) {
        return errorMessage(caught, SAVE_FAILED)
      }
    },
    [mutateAsync, sourceId],
  )

  if (data !== undefined) {
    return { caption: { state: 'ready', caption: data }, save }
  }
  if (error !== null) {
    const reason = errorMessage(error, LOAD_FAILED)
    return { caption: { state: 'failed', error: reason }, save }
  }
  return { caption: { state: 'loading' }, save }
}
