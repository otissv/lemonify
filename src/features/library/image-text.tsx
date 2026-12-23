import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { PictureTextState } from '@/features/sources/picture-text'
import type { PictureTextView } from '@/features/sources/picture-text'
import { imageTextQuery } from '@/features/sources/images-queries'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The text in this image could not be shown.'

/** A titled part of an image's details holding the text read in it. */
export function TextSection({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-body-md font-medium">
        Text in image
      </h3>
      {children}
    </section>
  )
}

/** A quiet line about the text: that it is being read, or that there is none. */
export function TextNote({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return <p className="text-body-sm text-muted-foreground">{children}</p>
}

/** The lines read, as they were read, one per line. */
export function ReadText({ text }: { text: string }): React.JSX.Element {
  return <p className="text-body-md whitespace-pre-line break-words">{text}</p>
}

function TextShown({ text }: { text: PictureTextView }): React.JSX.Element {
  if (text.state === PictureTextState.Waiting)
    return (
      <>
        {text.text !== null && <ReadText text={text.text} />}
        <TextNote>Reading the text…</TextNote>
      </>
    )
  if (text.text === null)
    return <TextNote>No text was found in this image.</TextNote>
  return <ReadText text={text.text} />
}

/**
 * The text read in an image (AI tools decisions 95 and 96), read-only. While
 * the image waits to be read in the person's script, any text read before is
 * still shown. It is read again when text changes in this tab or another.
 */
export function ImageText({
  sourceId,
}: {
  sourceId: string
}): React.JSX.Element {
  const { data, error } = useQuery(imageTextQuery(sourceId))
  return (
    <TextSection>
      {data !== undefined ? (
        <TextShown text={data} />
      ) : error === null ? (
        <TextNote>Loading the text…</TextNote>
      ) : (
        <p role="alert" className="text-body-md text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
    </TextSection>
  )
}
