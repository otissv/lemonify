import { z } from 'zod'

/** Where the text read in a picture stands (AI tools decisions 95 and 96). */
export enum PictureTextState {
  /** Not yet read with the person's script (decision 95); any text read with their old script is still given. */
  Waiting = 'waiting',
  /** Read, and no text was found. */
  None = 'none',
  /** Read, and the picture has text. */
  Read = 'read',
}

/** The text read in a picture, as the website and the command line show it (decision 96). */
export const pictureTextViewSchema = z.object({
  sourceId: z.string(),
  state: z.enum(PictureTextState),
  /** The lines read, one per line; null when none have been. */
  text: z.string().nullable(),
})

export type PictureTextView = z.infer<typeof pictureTextViewSchema>

/** A script a person can read text in (decision 93). */
export type TextScriptChoice = {
  id: string
  name: string
  languages: string
}

/** The script a person reads text in, and the scripts they can choose. */
export type TextScriptView = {
  script: string
  scripts: TextScriptChoice[]
}
