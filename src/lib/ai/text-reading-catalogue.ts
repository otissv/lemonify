import { z } from 'zod'

import { modelLicenceSchema, pinnedFileSchema } from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'
import type { TextScriptChoice } from '@/features/sources/picture-text'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './text-reading-models.json' with { type: 'json' }

/**
 * The catalogue of text reading (AI tools decisions 92 to 98): PaddleOCR's
 * text finder, shared by every script, and one reader per script with the
 * characters it writes. They run on the server's CPU workers (decision 94),
 * never in the browser (decision 98). Each file is pinned by SHA-256 and
 * kept in one folder below `ONNX_MODELS_ROOT`; the licence file comes from
 * PaddlePaddle's own repository, as the ONNX repository has none (decision 97).
 */
const positive = z.number().positive()
const channels = z.tuple([z.number(), z.number(), z.number()])
const id = z.string().regex(/^[a-z0-9-]+$/)

export const textScriptSchema = z.strictObject({
  /** Kept with each picture's text and in each person's setting. */
  id,
  name: z.string().min(1),
  /** The languages the reader is made for, as people are shown them. */
  languages: z.string().min(1),
  file: pinnedFileSchema,
  /** One character per line, in the order of the reader's outputs after the blank. */
  dictionary: pinnedFileSchema,
})
export type TextScript = z.infer<typeof textScriptSchema>

export const textReadingManifestSchema = z
  .strictObject({
    /** Finds the lines of text: a map of how likely each pixel is text. */
    detector: z.strictObject({
      name: id,
      description: z.string().min(1),
      directory: id,
      file: pinnedFileSchema,
      /** The picture is shrunk so its longest side is at most this, never grown. */
      longestSide: z.number().int().positive(),
      /** Both sides are rounded to a multiple of this. */
      multiple: z.number().int().positive(),
      /** Per channel in blue, green, red order, of values scaled to 0-1. */
      mean: channels,
      std: z.tuple([positive, positive, positive]),
      /** A pixel at least this likely is text. */
      threshold: z.number().min(0).max(1),
      /** A line whose pixels are on average less likely than this is left out. */
      boxThreshold: z.number().min(0).max(1),
      /** How far a line's box is grown past its pixels, relative to its area over its perimeter. */
      unclipRatio: positive,
      /** Lines of fewer pixels than this are left out. */
      minArea: z.number().int().positive(),
    }),
    /** Reads one line, scaled to `height` in blue, green, red order and to -1 to 1. */
    reader: z.strictObject({
      height: z.number().int().positive(),
      /** Longer lines are squeezed to this width. */
      maxWidth: z.number().int().positive(),
      /** A line read with less confidence than this, on average over its characters, is left out. */
      minConfidence: z.number().min(0).max(1),
    }),
    scripts: z.array(textScriptSchema).min(1),
    licenceFile: pinnedFileSchema,
    licence: modelLicenceSchema,
    /** The script a person reads in until they choose another (decision 93). */
    defaultScript: id,
  })
  .refine(
    ({ scripts, defaultScript }) =>
      scripts.some((script) => script.id === defaultScript),
    { message: 'The default script must be listed.' },
  )
export type TextReadingManifest = z.infer<typeof textReadingManifestSchema>

let manifest: TextReadingManifest | undefined

/** The pinned catalogue, read and validated once. */
export function textReadingManifest(): TextReadingManifest {
  manifest ??= textReadingManifestSchema.parse(manifestJson)
  return manifest
}

export function findTextScript(scriptId: string): TextScript | undefined {
  return textReadingManifest().scripts.find((script) => script.id === scriptId)
}

/** The ids of the scripts a person can choose. */
export function textScriptIds(): string[] {
  const ids: string[] = []
  for (const script of textReadingManifest().scripts) ids.push(script.id)
  return ids
}

/** The scripts a person can choose, as they are shown them (decision 93). */
export function textScriptChoices(): TextScriptChoice[] {
  const choices: TextScriptChoice[] = []
  for (const { id: scriptId, name, languages } of textReadingManifest().scripts)
    choices.push({ id: scriptId, name, languages })
  return choices
}

/** The files the text finder needs, in the order they are downloaded. */
export function textDetectorFiles(): PinnedFile[] {
  const { detector, licenceFile } = textReadingManifest()
  return [detector.file, licenceFile]
}

/** The files a script's reader needs. */
export function textScriptFiles(script: TextScript): PinnedFile[] {
  return [script.file, script.dictionary]
}
