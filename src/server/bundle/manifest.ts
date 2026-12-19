import { z } from 'zod'

import { MAX_DOCUMENT_NAME_LENGTH } from '@/features/documents/document'
import { withStrokeSourceIds } from '@/features/masks/stroke-sources'
import { DocumentPipelineSchema } from '@/features/pipeline/input-layer-rules'
import {
  MAX_WORKFLOW_NAME_LENGTH,
  WorkflowDefinitionSchema,
} from '@/features/workflows/workflow'

import { StrokeSchema } from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'
import type { Pipeline } from '@/features/pipeline/pipeline'

import { ValidationError } from '../errors.ts'
import { paintingHeads } from '../painting/stroke-records.ts'
import { SOURCE_MEDIA_TYPES } from '../tools/image-inspector.ts'

export const BUNDLE_FORMAT = 'lemonify-document'
/** The version files are written in: 3 added the strokes of painted layers, 4 the depths of Portrait focus steps (AI tools decision 40), held as objects by their digest, 5 the LUTs of LUT steps. */
export const BUNDLE_VERSION = 5
/** The last version before files could hold LUTs. */
const VERSION_BEFORE_LUTS = 4
/** The oldest version that can still be read: 2, when images became layers. */
export const MIN_BUNDLE_VERSION = 2
export const MANIFEST_ENTRY = 'manifest.json'
/** The strokes painted on the layers of the document and of the documents it uses, beside the manifest so a large painting does not count against its limit. */
export const STROKES_ENTRY = 'strokes.json'
/** The most a manifest may hold; it lists a pipeline, not images. */
export const MAX_MANIFEST_BYTES = 8 * 1024 * 1024

const NOT_A_BUNDLE = 'That file is not a Lemonify document.'
const NEWER_VERSION =
  'This document was made by a newer version of Lemonify. Update Lemonify to open it.'
const OLDER_VERSION =
  'This document was made by an older version of Lemonify, before images were layers, so it cannot be opened. Open it in that version and save it again, or add its images again here.'
const INVALID = 'The document file is not valid.'
const BROKEN_PAINTING =
  'The document file is missing a stroke of one of its paintings.'

function isUnique(values: ReadonlyArray<string>): boolean {
  return new Set(values).size === values.length
}

const hashSchema = z.string().regex(/^[0-9a-f]{64}$/)
const fileNameSchema = z.string().min(1).max(255)

/** An image the layers and second images of the document use, by the id its pipeline gives it. */
const sourceEntrySchema = z.strictObject({
  id: z.string().min(1),
  hash: hashSchema,
  fileName: fileNameSchema,
})

/** The finished image of an AI step, by the key the pipeline up to that step makes. */
const resultEntrySchema = z.strictObject({
  key: hashSchema,
  hash: hashSchema,
  stepId: z.uuid(),
  fileName: fileNameSchema,
  mediaType: z.enum(SOURCE_MEDIA_TYPES),
})

/** A document that a layer uses, at any depth, by the id the file's layers give it. */
const usedDocumentSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1).max(MAX_DOCUMENT_NAME_LENGTH),
  pipeline: DocumentPipelineSchema,
})

/** A workflow that a layer uses, at any depth, by the id the file's layers give it. */
const usedWorkflowSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1).max(MAX_WORKFLOW_NAME_LENGTH),
  definition: WorkflowDefinitionSchema,
})

/** A library LUT a LUT step uses, by the id the file's steps give it; its object is the LUT as the library stores it. */
const lutEntrySchema = z.strictObject({
  id: z.string().min(1),
  hash: hashSchema,
  name: z.string().min(1).max(255),
})

/**
 * What a document file says about the document: its name and pipeline, the
 * documents and workflows its layers use, and a list of the images it holds. The images are stored by the hash of their
 * bytes (`objects/<hash>`), so an image used twice is stored once and anything
 * that already has an image by its hash does not need it sent again.
 */
export const ManifestSchema = z
  .strictObject({
    format: z.literal(BUNDLE_FORMAT),
    version: z.union([
      z.literal(MIN_BUNDLE_VERSION),
      z.literal(VERSION_BEFORE_LUTS),
      z.literal(BUNDLE_VERSION),
    ]),
    name: z.string().min(1).max(MAX_DOCUMENT_NAME_LENGTH),
    pipeline: DocumentPipelineSchema,
    sources: z.array(sourceEntrySchema),
    results: z.array(resultEntrySchema),
    /** Every document and workflow the layers use, however deep: an import makes each anew. */
    documents: z.array(usedDocumentSchema),
    workflows: z.array(usedWorkflowSchema),
    luts: z.array(lutEntrySchema).default([]),
  })
  .refine(
    ({ luts }) => isUnique(luts.map(({ id }) => id)),
    'A LUT is listed twice.',
  )
  .refine(
    ({ documents, workflows }) =>
      isUnique([
        ...documents.map(({ id }) => id),
        ...workflows.map(({ id }) => id),
      ]),
    'A document or workflow is listed twice.',
  )
  .refine(
    ({ sources }) => isUnique(sources.map(({ id }) => id)),
    'An image is listed twice.',
  )
  .refine(
    ({ results }) => isUnique(results.map(({ key }) => key)),
    'A result is listed twice.',
  )

export type Manifest = z.output<typeof ManifestSchema>

const HeaderSchema = z.looseObject({
  format: z.literal(BUNDLE_FORMAT),
  version: z.number(),
})

export function objectEntry(hash: string): string {
  return `objects/${hash}`
}

/** Reads a manifest, saying in plain words why it is refused. */
export function parseManifest(bytes: Buffer): Manifest {
  let json: unknown
  try {
    json = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new ValidationError(NOT_A_BUNDLE)
  }
  const header = HeaderSchema.safeParse(json)
  if (!header.success) throw new ValidationError(NOT_A_BUNDLE)
  if (header.data.version > BUNDLE_VERSION) {
    throw new ValidationError(NEWER_VERSION)
  }
  if (header.data.version < MIN_BUNDLE_VERSION) {
    throw new ValidationError(OLDER_VERSION)
  }
  const manifest = ManifestSchema.safeParse(json)
  if (!manifest.success) throw new ValidationError(INVALID)
  return manifest.data
}

/** One stroke a file holds, after the stroke painted before it on the same layer (null for a layer's first). */
const StrokeEntrySchema = z.strictObject({
  parent: z.uuid().nullable(),
  stroke: StrokeSchema,
})

export const StrokeEntriesSchema = z
  .array(StrokeEntrySchema)
  .refine(
    (entries) => isUnique(entries.map(({ stroke }) => stroke.id)),
    'A stroke is listed twice.',
  )

export type StrokeEntry = z.output<typeof StrokeEntrySchema>

/** Reads the strokes a file holds, saying in plain words why they are refused. */
export function parseStrokes(bytes: Buffer): StrokeEntry[] {
  let json: unknown
  try {
    json = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new ValidationError(INVALID)
  }
  const entries = StrokeEntriesSchema.safeParse(json)
  if (!entries.success) throw new ValidationError(INVALID)
  return entries.data
}

const UNKNOWN_IMAGE = 'The document uses an image that is not in the file.'

function strokeWithSources(
  stroke: Stroke,
  sourceIds: ReadonlyMap<string, string>,
): Stroke {
  try {
    return withStrokeSourceIds(stroke, sourceIds)
  } catch (error) {
    if (error instanceof RangeError) {
      throw new ValidationError(UNKNOWN_IMAGE, { cause: error })
    }
    throw error
  }
}

/** Each painting of the pipeline, at any depth, as its strokes from the first to the newest, taken from the file's strokes. */
export function paintingChains(
  entries: ReadonlyArray<StrokeEntry>,
  pipeline: Pipeline,
  sourceIds: ReadonlyMap<string, string>,
): Stroke[][] {
  const byId = new Map(entries.map((entry) => [entry.stroke.id, entry]))
  const chains: Stroke[][] = []
  for (const head of paintingHeads(pipeline)) {
    const chain: Stroke[] = []
    const seen = new Set<string>()
    for (let at: string | null = head; at !== null; ) {
      const entry = byId.get(at)
      if (entry === undefined || seen.has(at)) {
        throw new ValidationError(BROKEN_PAINTING)
      }
      seen.add(at)
      chain.push(strokeWithSources(entry.stroke, sourceIds))
      at = entry.parent
    }
    chains.push(chain.reverse())
  }
  return chains
}
