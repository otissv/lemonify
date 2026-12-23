import { z } from 'zod'

/** The longest caption, in characters, whoever writes it (AI tools decision 89). */
export const MAX_CAPTION_LENGTH = 500

/** A caption as it is kept: one to `MAX_CAPTION_LENGTH` characters, trimmed. */
export const CaptionTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_CAPTION_LENGTH)

/** Who wrote a picture's caption (decision 89): a person's caption is never written over by the model. */
export enum CaptionAuthor {
  Model = 'model',
  Person = 'person',
}

/** Where a picture's caption stands. */
export enum CaptionState {
  /** The model has not got to the picture yet (decision 88). */
  Waiting = 'waiting',
  /** The model could not read the picture or found nothing in it to name. */
  None = 'none',
  /** The picture has a caption. */
  Written = 'written',
}

/** A picture's caption, as the website and the command line show it (AI tools decisions 85 to 90). */
export const captionViewSchema = z.object({
  sourceId: z.string(),
  state: z.enum(CaptionState),
  /** The caption; null unless `state` is `written`. */
  text: z.string().nullable(),
  /** Null while waiting. */
  writtenBy: z.enum(CaptionAuthor).nullable(),
  /** What a change names; null until a person has written a caption, so the model's never gets in the way of theirs. */
  revision: z.string().nullable(),
})

export type CaptionView = z.infer<typeof captionViewSchema>
