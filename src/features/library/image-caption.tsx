import { RiEditLine } from '@remixicon/react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  CaptionAuthor,
  CaptionState,
  MAX_CAPTION_LENGTH,
} from '@/features/sources/caption'
import type { CaptionView } from '@/features/sources/caption'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { LibraryActionButton } from '@/features/library/library-action-button'
import type {
  ImageCaption as ImageCaptionModel,
  ImageCaptionState,
} from '@/features/library/use-image-caption'

const WRITTEN_BY: Readonly<Record<CaptionAuthor, string>> = {
  [CaptionAuthor.Model]: 'Written by AI',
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
 * person's own, which the model then never writes over. It is read by
 * `useImageCaption` again when captions change in this tab or another.
 */
export function ImageCaption({
  caption,
}: {
  caption: ImageCaptionState
}): React.JSX.Element {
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
  return (
    <CaptionSection>
      <CaptionShown caption={caption.caption} />
    </CaptionSection>
  )
}

/** The actions-bar button that writes or edits the caption, in a dialog, at any time (AI tools decision 90). */
export function CaptionEditAction({
  caption,
  save,
}: ImageCaptionModel): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const text = caption.state === 'ready' ? caption.caption.text : null
  const label = text === null ? 'Write a caption' : 'Edit caption'

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <LibraryActionButton
            label={label}
            icon={RiEditLine}
            disabled={caption.state !== 'ready'}
          />
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              Your caption is kept, and the caption model never writes over it.
            </DialogDescription>
          </DialogHeader>
          {open && (
            <CaptionEditor
              initial={text ?? ''}
              onSave={save}
              onDone={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
