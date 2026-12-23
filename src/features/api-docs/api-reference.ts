import { z } from 'zod'

import type { ApiDocument } from '@/features/api-docs/api-document-contract'
import {
  limitsText,
  schemaText,
  shapesIn,
} from '@/features/api-docs/schema-text'
import { KEY_SECURITY } from '@/features/api/endpoint'
import type { ErrorCode } from '@/features/api/error-codes'

const FIRST_ERROR_STATUS = 400
const READ_ONLY_REFUSED: ErrorCode = 'read_only_key'

const contentSchema = z.record(z.string(), z.object({ schema: z.unknown() }))
const securitySchema = z.array(z.record(z.string(), z.unknown()))

const operationSchema = z.object({
  operationId: z.string(),
  summary: z.string().default(''),
  description: z.string().optional(),
  tags: z.array(z.string()).default([]),
  security: securitySchema.optional(),
  parameters: z
    .array(
      z.object({
        name: z.string(),
        in: z.string(),
        required: z.boolean().default(false),
        description: z.string().optional(),
        schema: z.unknown(),
      }),
    )
    .default([]),
  requestBody: z.object({ content: contentSchema }).optional(),
  responses: z.record(
    z.string(),
    z.object({ content: contentSchema.optional() }),
  ),
})

const referenceSchema = z.object({
  security: securitySchema.default([]),
  paths: z
    .record(z.string(), z.record(z.string(), operationSchema))
    .default({}),
  components: z
    .object({ schemas: z.record(z.string(), z.unknown()).default({}) })
    .default({ schemas: {} }),
})

const codeSchema = z.object({
  properties: z.object({ code: z.object({ enum: z.array(z.string()) }) }),
})

type Operation = z.infer<typeof operationSchema>

/** Who may use an endpoint. */
export enum Audience {
  Anyone = 'anyone',
  AnyKey = 'any-key',
  FullKey = 'full-key',
  PersonOnly = 'person-only',
}

/** What is sent or answered: its type in short, and the shared shapes that names. */
export type ShownShape = { text: string; shapes: string[] }

export type ShownInput = {
  name: string
  /** Where it goes: path, query or header. */
  place: string
  required: boolean
  type: string
  /** What it is held to, and what it is for. */
  note: string
}

export type ShownEndpoint = {
  /** Names it in the page's address. */
  id: string
  method: string
  path: string
  summary: string
  description: string | undefined
  audience: Audience
  inputs: ShownInput[]
  body: ShownShape | undefined
  answers: Array<{ status: string; shape: ShownShape | undefined }>
  errors: Array<{ status: string; codes: string[] }>
}

export type EndpointGroup = { tag: string; endpoints: ShownEndpoint[] }

export type ApiReference = {
  groups: EndpointGroup[]
  /** The shapes several endpoints share, by name. */
  shapes: Array<{ name: string } & ShownShape>
}

function shapeOf(schema: unknown): ShownShape {
  return { text: schemaText(schema), shapes: shapesIn(schema) }
}

function bodyOf(
  content: z.infer<typeof contentSchema> | undefined,
): ShownShape | undefined {
  const [first] = Object.values(content ?? {})
  return first === undefined ? undefined : shapeOf(first.schema)
}

function codesIn(content: z.infer<typeof contentSchema> | undefined): string[] {
  const [first] = Object.values(content ?? {})
  const parsed = codeSchema.safeParse(first?.schema)
  return parsed.success ? parsed.data.properties.code.enum : []
}

function audienceOf(
  { security }: Operation,
  usual: z.infer<typeof securitySchema>,
  codes: ReadonlyArray<string>,
): Audience {
  const ways = security ?? usual
  if (ways.length === 0) return Audience.Anyone
  if (!ways.some((way) => KEY_SECURITY in way)) return Audience.PersonOnly
  return codes.includes(READ_ONLY_REFUSED) ? Audience.FullKey : Audience.AnyKey
}

function inputsOf({ parameters }: Operation): ShownInput[] {
  return parameters.map(
    ({ name, in: place, required, description, schema }) => ({
      name,
      place,
      required,
      type: schemaText(schema),
      note: [limitsText(schema), description ?? '']
        .filter((part) => part !== '')
        .join('. '),
    }),
  )
}

function endpointOf(
  method: string,
  path: string,
  operation: Operation,
  usual: z.infer<typeof securitySchema>,
): ShownEndpoint {
  const answers: ShownEndpoint['answers'] = []
  const errors: ShownEndpoint['errors'] = []
  for (const [status, { content }] of Object.entries(operation.responses)) {
    if (Number(status) < FIRST_ERROR_STATUS) {
      answers.push({ status, shape: bodyOf(content) })
    } else errors.push({ status, codes: codesIn(content) })
  }
  return {
    id: operation.operationId,
    method: method.toUpperCase(),
    path,
    summary: operation.summary,
    description: operation.description,
    audience: audienceOf(
      operation,
      usual,
      errors.flatMap(({ codes }) => codes),
    ),
    inputs: inputsOf(operation),
    body: bodyOf(operation.requestBody?.content),
    answers,
    errors,
  }
}

/** What the page shows of an OpenAPI document: its endpoints by subject, and the shapes they share. */
export function apiReference(document: ApiDocument): ApiReference {
  const { security, paths, components } = referenceSchema.parse(document)
  const groups = new Map<string, ShownEndpoint[]>()
  for (const [path, item] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(item)) {
      const [tag = 'Other'] = operation.tags
      const endpoints = groups.get(tag) ?? []
      endpoints.push(endpointOf(method, path, operation, security))
      groups.set(tag, endpoints)
    }
  }
  const byTag = [...groups].sort(([a], [b]) => a.localeCompare(b))
  return {
    groups: byTag.map(([tag, endpoints]) => ({ tag, endpoints })),
    shapes: Object.entries(components.schemas).map(([name, schema]) => ({
      name,
      ...shapeOf(schema),
    })),
  }
}
