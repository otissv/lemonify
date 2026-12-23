import { JSON_SCHEMA_REGISTRY } from '@orpc/zod/zod4'
import type { OpenAPI } from '@orpc/contract'
import { z } from 'zod'

import { describedSchemas } from '@/features/api/described'
import {
  documentSummarySchema,
  sourceSummarySchema,
} from '@/features/documents/document'
import {
  MaskSchema,
  MaskStepSchema,
  MaskStepsSchema,
  StepMaskSchema,
} from '@/features/masks/mask'
import {
  SelectionSchema,
  SelectionShapeSchema,
  SelectionStepSchema,
} from '@/features/painting/selection'
import { CarriedMaskSchema, StrokeSchema } from '@/features/painting/stroke'
import { canvasSchema } from '@/features/pipeline/canvas'
import {
  DocumentChangeSchema,
  HistoryPatchSchema,
} from '@/features/pipeline/document-change'
import { namedItemSchema } from '@/features/pipeline/named-item'
import {
  EmbeddedDocumentStepSchema,
  GroupMemberSchema,
  GroupStepSchema,
  PipelineStepSchema,
} from '@/features/pipeline/pipeline'
import {
  WorkflowChangeSchema,
  WorkflowHistoryPatchSchema,
} from '@/features/workflows/workflow-change'
import { WorkflowDefinitionSchema } from '@/features/workflows/workflow'
import { captionViewSchema } from '@/features/sources/caption'
import { pictureTextViewSchema } from '@/features/sources/picture-text'
import { jobViewSchema } from '@/features/jobs/job-view'
import { runViewSchema } from '@/features/workflows/workflow-run'
import { workflowSummarySchema } from '@/features/workflows/workflow-view'
import { JsonValueSchema } from '@/lib/json-value'

/** The parts of the API's inputs and answers the document describes once, by the name it gives them. A schema that holds itself needs one. */
const NAMED: Readonly<Record<string, z.ZodType>> = {
  Canvas: canvasSchema,
  CarriedMask: CarriedMaskSchema,
  DocumentChange: DocumentChangeSchema,
  DocumentHistoryEntry: HistoryPatchSchema,
  DocumentSummary: documentSummarySchema,
  EmbeddedDocumentStep: EmbeddedDocumentStepSchema,
  GroupMember: GroupMemberSchema,
  GroupStep: GroupStepSchema,
  Image: sourceSummarySchema,
  ImageCaption: captionViewSchema,
  ImageText: pictureTextViewSchema,
  Job: jobViewSchema,
  JsonValue: JsonValueSchema,
  Mask: MaskSchema,
  MaskStep: MaskStepSchema,
  MaskSteps: MaskStepsSchema,
  NamedItem: namedItemSchema,
  PipelineStep: PipelineStepSchema,
  Selection: SelectionSchema,
  SelectionShape: SelectionShapeSchema,
  SelectionShapeStep: SelectionStepSchema.options[0],
  SelectionStep: SelectionStepSchema,
  StepMask: StepMaskSchema,
  Stroke: StrokeSchema,
  WorkflowChange: WorkflowChangeSchema,
  WorkflowDefinition: WorkflowDefinitionSchema,
  WorkflowHistoryEntry: WorkflowHistoryPatchSchema,
  WorkflowRun: runViewSchema,
  WorkflowSummary: workflowSummarySchema,
}

const LOCAL = '#/$defs/'
export const SHARED = '#/components/schemas/'
/** What Zod calls a schema that holds itself and has no name. */
const UNNAMED = '__'

type Node = Record<string, unknown>
type DescribedSchema = Parameters<typeof JSON_SCHEMA_REGISTRY.add<z.ZodType>>[1]

const names = z.registry<{ id: string }>()
for (const [id, schema] of Object.entries(NAMED)) names.add(schema, { id })

/** Gives oRPC's converter the description of every schema a contract only describes. */
export function registerDescriptions(): void {
  for (const [stand, schema] of describedSchemas()) {
    if (JSON_SCHEMA_REGISTRY.has(stand)) continue
    const { $schema: _dialect, ...description } = z.toJSONSchema(schema, {
      io: 'input',
      metadata: names,
    })
    // Zod's and oRPC's own types for JSON Schema differ only in keywords Zod never writes.
    JSON_SCHEMA_REGISTRY.add(stand, description as DescribedSchema)
  }
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Moves the definitions each description carries to the document's shared schemas, where every description finds them. */
export function withSharedSchemas(
  document: OpenAPI.Document,
): OpenAPI.Document {
  const shared: Record<string, unknown> = {}

  function keep(definitions: Node): void {
    for (const [name, definition] of Object.entries(definitions)) {
      if (name.startsWith(UNNAMED)) {
        throw new Error(
          `A schema that holds itself has no name in api-schemas.ts: ${JSON.stringify(definition).slice(0, 200)}`,
        )
      }
      if (shared[name] === undefined) {
        shared[name] = {}
        shared[name] = moved(definition)
      }
    }
  }

  function moved(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(moved)
    if (!isNode(value)) return value
    // `readOnly` means something else in OpenAPI than in Zod.
    const { $defs, readOnly: _readOnly, ...rest } = value
    if (isNode($defs)) keep($defs)
    const next: Node = {}
    for (const [key, each] of Object.entries(rest)) {
      const isLocal =
        key === '$ref' && typeof each === 'string' && each.startsWith(LOCAL)
      next[key] = isLocal ? SHARED + each.slice(LOCAL.length) : moved(each)
    }
    return next
  }

  const paths = moved(document.paths) as OpenAPI.PathsObject
  const sorted = Object.fromEntries(
    Object.entries(shared).sort(([a], [b]) => (a < b ? -1 : 1)),
  )
  return {
    ...document,
    paths,
    components: {
      ...document.components,
      schemas: sorted as NonNullable<OpenAPI.ComponentsObject['schemas']>,
    },
  }
}
