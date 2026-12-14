import { useEffect, useState } from 'react'

import type { PictureTextView } from '@/features/sources/picture-text'
import { imageText } from '@/features/sources/text-functions'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The text in this image could not be shown.'

export type ImageTextState =
  | { state: 'loading' }
  | { state: 'ready'; text: PictureTextView }
  | { state: 'failed'; error: string }

/**
 * The text read in an image (AI tools decisions 95 and 96), read again
 * whenever `version` changes: when text was read or the script changed.
 */
export function useImageText(
  sourceId: string,
  version: number,
): ImageTextState {
  const [text, setText] = useState<ImageTextState>({ state: 'loading' })

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` asks for the text again
  useEffect(() => {
    let current = true
    imageText({ data: { id: sourceId } }).then(
      (view) => {
        if (current) setText({ state: 'ready', text: view })
      },
      (caught: unknown) => {
        if (current)
          setText({ state: 'failed', error: errorMessage(caught, LOAD_FAILED) })
      },
    )
    return () => {
      current = false
    }
  }, [sourceId, version])

  return text
}
