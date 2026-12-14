import { useCallback, useEffect, useState } from 'react'

import {
  imageCaption,
  writeImageCaption,
} from '@/features/sources/caption-functions'
import type { CaptionView } from '@/features/sources/caption'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The caption could not be read.'
const SAVE_FAILED = 'The caption could not be saved.'

export type ImageCaptionState =
  | { state: 'loading' }
  | { state: 'ready'; caption: CaptionView }
  | { state: 'failed'; error: string }

export type ImageCaption = {
  caption: ImageCaptionState
  /** Keeps the person's caption; resolves to why it was refused, or null once it is kept. */
  save: (text: string) => Promise<string | null>
}

/**
 * An image's caption (AI tools decisions 88 and 89), read again whenever
 * `version` changes: when the model or another tab wrote one.
 */
export function useImageCaption(
  sourceId: string,
  version: number,
): ImageCaption {
  const [caption, setCaption] = useState<ImageCaptionState>({
    state: 'loading',
  })

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` asks for the caption again
  useEffect(() => {
    let current = true
    imageCaption({ data: { id: sourceId } }).then(
      (view) => {
        if (current) setCaption({ state: 'ready', caption: view })
      },
      (caught: unknown) => {
        if (current)
          setCaption({
            state: 'failed',
            error: errorMessage(caught, LOAD_FAILED),
          })
      },
    )
    return () => {
      current = false
    }
  }, [sourceId, version])

  const save = useCallback(
    async (text: string): Promise<string | null> => {
      try {
        const view = await writeImageCaption({ data: { id: sourceId, text } })
        setCaption({ state: 'ready', caption: view })
        return null
      } catch (caught) {
        return errorMessage(caught, SAVE_FAILED)
      }
    },
    [sourceId],
  )

  return { caption, save }
}
