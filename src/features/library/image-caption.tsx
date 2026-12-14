import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  CaptionAuthor,
  CaptionState,
  MAX_CAPTION_LENGTH,
} from '@/features/sources/caption'
import type { CaptionView } from '@/features/sources/caption'
import { useImageCaption } from '@/features/library/use-image-caption'
import { useLibraryStore } from '@/store/library-store'

const WRITTEN_BY: Readonly<Record<CaptionAuthor, string>> = {
  [CaptionAuthor.Model]: 'Written by the caption model',
  [CaptionAuthor.Person]: 'Written by you',
}

/** A titled part of an image's details holding its caption. */
export function CaptionSection({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-body-md font-medium">
        Caption
      </h3>
      {children}
    </section>
  )
}

/** A quiet line about the caption: who wrote it, or why there is none. */
export function CaptionNote({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return <p className="text-body-sm text-muted-foreground">{children}</p>
}

/** The caption itself. */
export function CaptionText({ text }: { text: string }): React.JSX.Element {
  return <p className="text-body-md break-words">{text}</p>
}

interface CaptionEditorProps {
  initial: string
  /** Resolves to why the caption was refused, or null once it is kept. */
  onSave: (text: string) => Promise<string | null>
  onDone: () => void
}

/** A field to write the caption in, saved with the button and left with Cancel or Escape. */
export function CaptionEditor({
  initial,
  onSave,
  onDone,
}: CaptionEditorProps): React.JSX.Element {
  const [text, setText] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const errorId = useId()

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault()
    setSaving(true)
    const refused = await onSave(text)
    setSaving(false)
    if (refused === null) onDone()
    else setError(refused)
  }

  function handleChange(event: React.ChangeEvent<HTMLTextAreaElement>): void {
    setText(event.target.value)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLFormElement>): void {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onDone()
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
    >
      <Textarea
        aria-label="Caption"
        aria-invalid={error !== null}
        aria-describedby={error === null ? undefined : errorId}
        value={text}
        maxLength={MAX_CAPTION_LENGTH}
        autoFocus
        readOnly={saving}
        onChange={handleChange}
      />
      {error !== null && (
        <p id={errorId} role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={saving}>
          Save caption
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function CaptionShown({
  caption,
}: {
  caption: CaptionView
}): React.JSX.Element {
  if (caption.state === CaptionState.Waiting)
    return <CaptionNote>Writing a caption…</CaptionNote>
  if (caption.text === null || caption.writtenBy === null)
    return (
      <CaptionNote>No caption could be written for this image.</CaptionNote>
    )
  return (
    <>
      <CaptionText text={caption.text} />
      <CaptionNote>{WRITTEN_BY[caption.writtenBy]}</CaptionNote>
    </>
  )
}

/**
 * An image's caption (AI tools decisions 88 to 90): the model's, or the
 * person's own, which they can write or edit at any time and the model then
 * never writes over. It is read again when captions change in this tab or
 * another.
 */
export function ImageCaption({
  sourceId,
}: {
  sourceId: string
}): React.JSX.Element {
  const version = useLibraryStore((state) => state.captionVersion)
  const { caption, save } = useImageCaption(sourceId, version)
  const [editing, setEditing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)

  useEffect(() => {
    if (editing || !returnFocus.current) return
    returnFocus.current = false
    editButton.current?.focus()
  }, [editing])

  function handleEdit(): void {
    setEditing(true)
  }

  function handleDone(): void {
    returnFocus.current = true
    setEditing(false)
  }

  if (caption.state === 'loading')
    return (
      <CaptionSection>
        <CaptionNote>Reading the caption…</CaptionNote>
      </CaptionSection>
    )
  if (caption.state === 'failed')
    return (
      <CaptionSection>
        <p role="alert" className="text-body-md text-destructive">
          {caption.error}
        </p>
      </CaptionSection>
    )
  const text = caption.caption.text
  if (editing)
    return (
      <CaptionSection>
        <CaptionEditor initial={text ?? ''} onSave={save} onDone={handleDone} />
      </CaptionSection>
    )
  return (
    <CaptionSection>
      <CaptionShown caption={caption.caption} />
      <Button
        ref={editButton}
        className="self-start"
        variant="outline"
        size="sm"
        onClick={handleEdit}
      >
        {text === null ? 'Write a caption' : 'Edit caption'}
      </Button>
    </CaptionSection>
  )
}
