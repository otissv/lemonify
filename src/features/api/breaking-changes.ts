import { z } from 'zod'

const typeSchema = z.union([z.string(), z.array(z.string())])

const schemaSchema = z.looseObject({
  type: typeSchema.optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  required: z.array(z.string()).optional(),
  enum: z.array(z.unknown()).optional(),
  items: z.unknown().optional(),
  additionalProperties: z.unknown().optional(),
  anyOf: z.array(z.unknown()).optional(),
  oneOf: z.array(z.unknown()).optional(),
})

type JsonSchema = z.infer<typeof schemaSchema>

const contentSchema = z.record(
  z.string(),
  z.looseObject({ schema: z.unknown().optional() }),
)

const operationSchema = z.looseObject({
  parameters: z
    .array(
      z.looseObject({
        name: z.string(),
        in: z.string(),
        required: z.boolean().optional(),
        schema: z.unknown().optional(),
      }),
    )
    .optional(),
  requestBody: z
    .looseObject({
      required: z.boolean().optional(),
      content: contentSchema.optional(),
    })
    .optional(),
  responses: z
    .record(z.string(), z.looseObject({ content: contentSchema.optional() }))
    .optional(),
})

type Operation = z.infer<typeof operationSchema>

const documentSchema = z.looseObject({
  paths: z
    .record(z.string(), z.record(z.string(), operationSchema))
    .default({}),
  components: z
    .looseObject({ schemas: z.record(z.string(), z.unknown()).default({}) })
    .default({ schemas: {} }),
})

const SHARED = '#/components/schemas/'

const refSchema = z.looseObject({ $ref: z.string().startsWith(SHARED) })
const kindSchema = z.looseObject({ const: z.string() })

type Shared = Readonly<Record<string, unknown>>

/** Which way a value goes: the app sends it, or the API does. */
enum Direction {
  Request = 'request',
  Response = 'response',
}

/** The lowest a limit may go before it refuses what was taken, by its name. */
const UPPER_LIMITS = ['maxLength', 'maxItems', 'maximum', 'maxProperties']
const LOWER_LIMITS = ['minLength', 'minItems', 'minimum', 'minProperties']
/** Compared as they are: any difference is called breaking, since telling which way it goes is not worth getting wrong. */
const EXACT = [
  'allOf',
  'not',
  'const',
  'pattern',
  'format',
  'propertyNames',
  'contentMediaType',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'uniqueItems',
]

const FIRST_ERROR_STATUS = 400

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function hasRef(value: unknown): boolean {
  return JSON.stringify(value)?.includes('"$ref"') ?? false
}

function readSchema(value: unknown): JsonSchema {
  const parsed = schemaSchema.safeParse(value)
  return parsed.success ? parsed.data : {}
}

/** Each value a schema lists, or undefined when it takes any. */
function listed(value: string | unknown[] | undefined): string[] | undefined {
  if (value === undefined) return undefined
  const values = Array.isArray(value) ? value : [value]
  return values.map((each) => JSON.stringify(each))
}

/** Whether everything `narrow` takes is taken by `wide` too. */
function covers(
  wide: string[] | undefined,
  narrow: string[] | undefined,
): boolean {
  if (wide === undefined) return true
  if (narrow === undefined) return false
  return narrow.every((value) => wide.includes(value))
}

function limitsTightened(before: JsonSchema, after: JsonSchema): string[] {
  const tightened: string[] = []
  for (const name of UPPER_LIMITS) {
    const now = after[name]
    const was = before[name]
    if (typeof now !== 'number') continue
    if (typeof was !== 'number' || now < was) tightened.push(name)
  }
  for (const name of LOWER_LIMITS) {
    const now = after[name]
    const was = before[name]
    if (typeof now !== 'number') continue
    if (typeof was !== 'number' || now > was) tightened.push(name)
  }
  return tightened
}

/** The name of the shared schema a value points at. */
function sharedName(value: unknown): string | undefined {
  const parsed = refSchema.safeParse(value)
  return parsed.success ? parsed.data.$ref.slice(SHARED.length) : undefined
}

function resolved(value: unknown, shared: Shared): unknown {
  const name = sharedName(value)
  return name === undefined ? value : shared[name]
}

/** The options of a `oneOf` by the kind each says it is, or undefined when they do not all say so in one field. */
function byKind(
  options: ReadonlyArray<unknown> | undefined,
  shared: Shared,
): Map<string, unknown> | undefined {
  const [first, ...others] = (options ?? []).map((option) =>
    readSchema(resolved(option, shared)),
  )
  if (first === undefined) return undefined
  for (const field of Object.keys(first.properties ?? {})) {
    const kinds = new Map<string, unknown>()
    for (const [index, { properties }] of [first, ...others].entries()) {
      const kind = kindSchema.safeParse(properties?.[field])
      if (kind.success) kinds.set(kind.data.const, options?.[index])
    }
    if (kinds.size === options?.length) return kinds
  }
  return undefined
}

class Comparison {
  readonly found: string[] = []
  readonly #was: Shared
  readonly #now: Shared
  /** The pairs of shared schemas compared already, so one that holds itself ends. */
  readonly #compared = new Set<string>()

  constructor(was: Shared, now: Shared) {
    this.#was = was
    this.#now = now
  }

  operation(where: string, before: Operation, after: Operation): void {
    this.#parameters(where, before, after)
    this.#body(where, before, after)
    for (const [status, response] of Object.entries(before.responses ?? {})) {
      const now = after.responses?.[status]
      const isError = Number(status) >= FIRST_ERROR_STATUS
      if (now === undefined) {
        if (!isError) this.found.push(`${where}: no longer answers ${status}`)
        continue
      }
      this.#content(
        `${where} ${status}`,
        response.content,
        now.content,
        Direction.Response,
      )
    }
  }

  #parameters(where: string, before: Operation, after: Operation): void {
    const was = new Map(
      (before.parameters ?? []).map((each) => [
        `${each.in} ${each.name}`,
        each,
      ]),
    )
    const now = new Map(
      (after.parameters ?? []).map((each) => [`${each.in} ${each.name}`, each]),
    )
    for (const [name, parameter] of was) {
      const kept = now.get(name)
      if (kept === undefined) {
        this.found.push(`${where}: the ${name} parameter is gone`)
        continue
      }
      this.#schema(
        `${where} ${name}`,
        parameter.schema,
        kept.schema,
        Direction.Request,
      )
    }
    for (const [name, { required }] of now) {
      if (required && !was.get(name)?.required) {
        this.found.push(`${where}: the ${name} parameter is now required`)
      }
    }
  }

  #body(where: string, before: Operation, after: Operation): void {
    if (after.requestBody?.required && !before.requestBody?.required) {
      this.found.push(`${where}: a body is now required`)
    }
    this.#content(
      `${where} body`,
      before.requestBody?.content,
      after.requestBody?.content,
      Direction.Request,
    )
  }

  #content(
    where: string,
    before: z.infer<typeof contentSchema> | undefined,
    after: z.infer<typeof contentSchema> | undefined,
    direction: Direction,
  ): void {
    for (const [type, { schema }] of Object.entries(before ?? {})) {
      const now = after?.[type]
      if (now === undefined) this.found.push(`${where}: ${type} is gone`)
      else this.#schema(where, schema, now.schema, direction)
    }
  }

  #schema(
    where: string,
    beforeValue: unknown,
    afterValue: unknown,
    direction: Direction,
  ): void {
    const names = [sharedName(beforeValue), sharedName(afterValue)]
    if (names.some((name) => name !== undefined)) {
      const pair = JSON.stringify([...names, direction])
      if (this.#compared.has(pair)) return
      this.#compared.add(pair)
    } else if (same(beforeValue, afterValue) && !hasRef(beforeValue)) {
      return
    }
    const before = readSchema(resolved(beforeValue, this.#was))
    const after = readSchema(resolved(afterValue, this.#now))
    this.#kinds(where, before, after, direction)
    this.#choices(where, before, after, direction)
    for (const name of EXACT) {
      if (!same(before[name], after[name])) {
        this.found.push(`${where}: ${name} changed`)
      }
    }
    // What is sent must still be taken; what is answered must be no more than it was.
    const [wide, narrow] =
      direction === Direction.Request ? [after, before] : [before, after]
    if (!covers(listed(wide.type), listed(narrow.type))) {
      this.found.push(`${where}: the type changed`)
    }
    const isErrorCode =
      direction === Direction.Response && where.endsWith('.code')
    if (!isErrorCode && !covers(listed(wide.enum), listed(narrow.enum))) {
      this.found.push(`${where}: the values it can have changed`)
    }
    for (const name of limitsTightened(narrow, wide)) {
      this.found.push(`${where}: ${name} changed`)
    }
    this.#properties(where, before, after, direction)
    if (before.items !== undefined && after.items !== undefined) {
      this.#schema(`${where}[]`, before.items, after.items, direction)
    }
    if (!same(before.additionalProperties, after.additionalProperties)) {
      this.#others(where, before, after, direction)
    }
  }

  /** A new kind breaks nothing: the API says apps must pass over a kind they do not know. */
  #kinds(
    where: string,
    before: JsonSchema,
    after: JsonSchema,
    direction: Direction,
  ): void {
    if (before.oneOf === undefined && after.oneOf === undefined) return
    const was = byKind(before.oneOf, this.#was)
    const now = byKind(after.oneOf, this.#now)
    if (was === undefined || now === undefined) {
      if (!same(before.oneOf, after.oneOf)) {
        this.found.push(`${where}: oneOf changed`)
      }
      return
    }
    for (const [kind, option] of was) {
      if (now.has(kind)) {
        this.#schema(`${where}(${kind})`, option, now.get(kind), direction)
      } else if (direction === Direction.Request) {
        this.found.push(`${where}: the kind ${kind} is gone`)
      }
    }
  }

  #choices(
    where: string,
    { anyOf: before }: JsonSchema,
    { anyOf: after }: JsonSchema,
    direction: Direction,
  ): void {
    if (before === undefined && after === undefined) return
    if (before?.length !== after?.length) {
      this.found.push(`${where}: anyOf changed`)
      return
    }
    for (const [index, choice] of (before ?? []).entries()) {
      this.#schema(where, choice, after?.[index], direction)
    }
  }

  #properties(
    where: string,
    before: JsonSchema,
    after: JsonSchema,
    direction: Direction,
  ): void {
    for (const [name, schema] of Object.entries(before.properties ?? {})) {
      const now = after.properties?.[name]
      if (now === undefined) this.found.push(`${where}.${name}: is gone`)
      else this.#schema(`${where}.${name}`, schema, now, direction)
    }
    const was = new Set(before.required)
    const now = new Set(after.required)
    if (direction === Direction.Request) {
      for (const name of now) {
        if (!was.has(name)) this.found.push(`${where}.${name}: is now required`)
      }
      return
    }
    for (const name of was) {
      if (!now.has(name) && after.properties?.[name] !== undefined) {
        this.found.push(`${where}.${name}: is no longer always there`)
      }
    }
  }

  /** The values of names a schema does not list. */
  #others(
    where: string,
    { additionalProperties: before }: JsonSchema,
    { additionalProperties: after }: JsonSchema,
    direction: Direction,
  ): void {
    if (typeof before === 'object' && typeof after === 'object') {
      this.#schema(`${where}.*`, before, after, direction)
      return
    }
    const refusesMore = after === false && direction === Direction.Request
    const saysOther = typeof before === 'object' || typeof after === 'object'
    if (refusesMore || saysOther) {
      this.found.push(`${where}: the other names it can have changed`)
    }
  }
}

/**
 * What in `after` would break an app written for `before`, two OpenAPI
 * documents: something it calls, sends or reads is gone, refused or not what
 * it was. New endpoints, optional inputs, answer fields, error codes and kinds
 * of a thing break nothing. A difference it cannot judge counts as breaking.
 */
export function breakingChanges(before: unknown, after: unknown): string[] {
  const { paths: was, components: wasShared } = documentSchema.parse(before)
  const { paths: now, components: nowShared } = documentSchema.parse(after)
  const comparison = new Comparison(wasShared.schemas, nowShared.schemas)
  for (const [path, operations] of Object.entries(was)) {
    for (const [method, operation] of Object.entries(operations)) {
      const where = `${method.toUpperCase()} ${path}`
      const kept = now[path]?.[method]
      if (kept === undefined) comparison.found.push(`${where}: is gone`)
      else comparison.operation(where, operation, kept)
    }
  }
  return comparison.found
}
