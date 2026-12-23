import { z } from 'zod'

import { StrokeSchema } from '@/features/painting/stroke'
import type { UsedItem } from '@/features/pipeline/layer-kinds'
import { PipelineSchema } from '@/features/pipeline/pipeline'
import type {
  PlanLookups,
  PlanLutFile,
} from '@/features/pipeline/plan/plan-pipeline'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import { usedPicture } from '@/features/pipeline/plan/used-picture'
import type { UsedSources } from '@/features/pipeline/plan/used-picture'
import { WorkflowDefinitionSchema } from '@/features/workflows/workflow'

const KEY_PATTERN = /^[0-9a-f]{64}$/

/** What planning needs of a stored image, without where it is kept. */
export const PlanImageSchema = z.strictObject({
  contentHash: z.string().regex(KEY_PATTERN),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
})

export type PlanImage = z.output<typeof PlanImageSchema>

/** A saved stroke with the digest of the painting up to it. */
export const DigestedStrokeSchema = z.strictObject({
  stroke: StrokeSchema,
  digest: z.string().regex(KEY_PATTERN),
})

/**
 * What the server planner reads from the database, as the browser holds it
 * (section 3 of the browser preview to-do), so the browser plans a pipeline as
 * the server does. Each is the answer for the User who asked: null when it is
 * gone or is not theirs, so the browser knows that too. Images are named by
 * id; the browser reads each one's preview copy.
 */
export const PlanInputsSchema = z.strictObject({
  images: z.record(z.string(), PlanImageSchema.nullable()),
  documents: z.record(z.string(), PipelineSchema.nullable()),
  workflows: z.record(z.string(), WorkflowDefinitionSchema.nullable()),
  /** A painting's strokes, first to last, by its newest stroke. */
  paintings: z.record(z.string(), z.array(DigestedStrokeSchema).nullable()),
  /** Whether an AI step's result is stored, by the result key. */
  aiResults: z.record(z.string(), z.boolean()),
  /** Whether a Portrait focus depth is kept in one of the User's documents, by its digest (AI tools decision 40). */
  depths: z.record(z.string(), z.boolean()),
  /** A library LUT's content hash, by its id. */
  luts: z.record(
    z.string(),
    z.strictObject({ contentHash: z.string().regex(KEY_PATTERN) }).nullable(),
  ),
})

export type PlanInputs = z.output<typeof PlanInputsSchema>

/** One thing the browser asks the server for when it plans something it has not seen. */
export const PlanInputQuerySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('image'), id: z.string().min(1) }),
  z.strictObject({ kind: z.literal('document'), id: z.string().min(1) }),
  z.strictObject({ kind: z.literal('workflow'), id: z.string().min(1) }),
  z.strictObject({ kind: z.literal('painting'), head: z.string().min(1) }),
  z.strictObject({
    kind: z.literal('ai-result'),
    key: z.string().regex(KEY_PATTERN),
  }),
  z.strictObject({
    kind: z.literal('depth'),
    digest: z.string().regex(KEY_PATTERN),
  }),
  z.strictObject({ kind: z.literal('lut'), id: z.string().min(1) }),
])

export type PlanInputQuery = z.output<typeof PlanInputQuerySchema>

/** Each kind of thing, and what the browser calls its id. */
const PART_NAMES = {
  image: 'id',
  document: 'id',
  workflow: 'id',
  painting: 'head',
  'ai-result': 'key',
  depth: 'digest',
  lut: 'id',
} as const satisfies Record<PlanInputQuery['kind'], string>

const kinds = Object.keys(PART_NAMES) as [
  PlanInputQuery['kind'],
  ...PlanInputQuery['kind'][],
]

/** The address of one thing needed to draw. */
export const drawingPartParams = z.object({
  kind: z.enum(kinds),
  id: z.string(),
})

export type DrawingPart = z.infer<typeof drawingPartParams>

/** The query an address stands for, checked by `PlanInputQuerySchema`. */
export function queryOfPart({ kind, id }: DrawingPart): unknown {
  return { kind, [PART_NAMES[kind]]: id }
}

export function partOfQuery(query: PlanInputQuery): DrawingPart {
  switch (query.kind) {
    case 'painting':
      return { kind: query.kind, id: query.head }
    case 'ai-result':
      return { kind: query.kind, id: query.key }
    case 'depth':
      return { kind: query.kind, id: query.digest }
    default:
      return { kind: query.kind, id: query.id }
  }
}

export function emptyPlanInputs(): PlanInputs {
  return {
    images: {},
    documents: {},
    workflows: {},
    paintings: {},
    aiResults: {},
    depths: {},
    luts: {},
  }
}

/** The lookups planning on the server reads from, before where an image is kept is added. */
export interface PlanReaders {
  used: UsedSources
  painting(head: string): Promise<ReadonlyArray<PaintStroke> | undefined>
  aiResultPath(key: string): Promise<string | undefined>
  /** Where the engine reads a Portrait focus depth, or undefined when none of the User's documents keeps it. */
  depth(digest: string): Promise<string | undefined>
  lut(id: string): Promise<PlanLutFile | undefined>
}

/**
 * Lookups that answer from `readers` and write down every answer in
 * `inputs`, so the browser can be given exactly what a plan read.
 */
export function recordingLookups(
  readers: PlanReaders,
  inputs: PlanInputs,
): PlanLookups {
  const used: UsedSources = {
    async document(id) {
      const pipeline = await readers.used.document(id)
      inputs.documents[id] = pipeline ?? null
      return pipeline
    },
    async workflow(id) {
      const definition = await readers.used.workflow(id)
      inputs.workflows[id] = definition ?? null
      return definition
    },
    async image(id) {
      const image = await readers.used.image(id)
      inputs.images[id] =
        image === undefined
          ? null
          : {
              contentHash: image.contentHash,
              width: image.width,
              height: image.height,
            }
      return image
    },
  }
  return {
    source: (id) => used.image(id),
    used: (item: UsedItem) => usedPicture(item, used),
    async painting(head) {
      const strokes = await readers.painting(head)
      inputs.paintings[head] = strokes === undefined ? null : [...strokes]
      return strokes
    },
    async aiResultPath(key) {
      const path = await readers.aiResultPath(key)
      inputs.aiResults[key] = path !== undefined
      return path
    },
    async depth(digest) {
      const path = await readers.depth(digest)
      inputs.depths[digest] = path !== undefined
      return path
    },
    async lut(id) {
      const found = await readers.lut(id)
      inputs.luts[id] =
        found === undefined ? null : { contentHash: found.contentHash }
      return found
    },
  }
}
