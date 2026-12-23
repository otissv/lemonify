import { z } from 'zod'

const SHARED = '#/components/schemas/'
const INDENT = '  '
const ANYTHING = 'anything'

const schemaShape = z.looseObject({
  $ref: z.string().optional(),
  type: z.union([z.string(), z.array(z.string())]).optional(),
  const: z.unknown().optional(),
  enum: z.array(z.unknown()).optional(),
  anyOf: z.array(z.unknown()).optional(),
  oneOf: z.array(z.unknown()).optional(),
  items: z.unknown().optional(),
  prefixItems: z.array(z.unknown()).optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  required: z.array(z.string()).optional(),
  additionalProperties: z.unknown().optional(),
  contentMediaType: z.string().optional(),
  minLength: z.number().optional(),
  maxLength: z.number().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  minItems: z.number().optional(),
  maxItems: z.number().optional(),
  default: z.unknown().optional(),
})

type Schema = z.infer<typeof schemaShape>

function read(value: unknown): Schema {
  const parsed = schemaShape.safeParse(value)
  return parsed.success ? parsed.data : {}
}

/** A range in words, without the ends that say nothing, such as the largest whole number there is. */
function rangeText(
  least: number | undefined,
  most: number | undefined,
  unit: string,
): string | undefined {
  const from = least === undefined || least <= -Number.MAX_SAFE_INTEGER
  const to = most === undefined || most >= Number.MAX_SAFE_INTEGER
  if (from && to) return undefined
  if (to) return `at least ${least}${unit}`
  if (from) return `at most ${most}${unit}`
  return least === most ? `${least}${unit}` : `${least} to ${most}${unit}`
}

/** What a value is held to beside its type, in words; empty when that is nothing. */
export function limitsText(value: unknown): string {
  const schema = read(value)
  const { minLength, maxLength, minimum, maximum, minItems, maxItems } = schema
  const parts = [
    rangeText(minLength, maxLength, ' characters'),
    rangeText(minimum, maximum, ''),
    schema.prefixItems === undefined
      ? rangeText(minItems, maxItems, ' items')
      : undefined,
    schema.default === undefined
      ? undefined
      : `${JSON.stringify(schema.default)} when left out`,
  ]
  return parts.filter((part) => part !== undefined).join(', ')
}

function isUnion(text: string): boolean {
  return text.includes(' | ')
}

function arrayText({ items, prefixItems }: Schema, indent: string): string {
  if (prefixItems !== undefined) {
    const each = prefixItems.map((item) => schemaText(item, indent))
    return `[${each.join(', ')}]`
  }
  const item = schemaText(items, indent)
  return isUnion(item) ? `(${item})[]` : `${item}[]`
}

function objectText(schema: Schema, indent: string): string {
  const { properties = {}, required = [], additionalProperties } = schema
  const inner = indent + INDENT
  const lines: string[] = []
  for (const [name, value] of Object.entries(properties)) {
    const mark = required.includes(name) ? '' : '?'
    const limits = limitsText(value)
    const note = limits === '' ? '' : `  // ${limits}`
    lines.push(`${inner}${name}${mark}: ${schemaText(value, inner)}${note}`)
  }
  if (typeof additionalProperties === 'object') {
    const other = schemaText(additionalProperties, inner)
    if (other !== ANYTHING || lines.length === 0) {
      lines.push(`${inner}[name]: ${other}`)
    }
  }
  return lines.length === 0 ? 'object' : `{\n${lines.join('\n')}\n${indent}}`
}

function typeText(schema: Schema, type: string, indent: string): string {
  switch (type) {
    case 'object':
      return objectText(schema, indent)
    case 'array':
      return arrayText(schema, indent)
    case 'string':
      return schema.contentMediaType === undefined ? 'string' : 'file'
    default:
      return type
  }
}

/** The name of the shared shape a schema points at. */
export function sharedName(reference: string): string | undefined {
  return reference.startsWith(SHARED)
    ? reference.slice(SHARED.length)
    : undefined
}

/** A JSON Schema as short text a person can read, much as TypeScript writes a type. A shared shape is only named. */
export function schemaText(value: unknown, indent = ''): string {
  const schema = read(value)
  if (schema.$ref !== undefined) return sharedName(schema.$ref) ?? ANYTHING
  if (schema.const !== undefined) return JSON.stringify(schema.const)
  if (schema.enum !== undefined) {
    return schema.enum.map((each) => JSON.stringify(each)).join(' | ')
  }
  const options = schema.anyOf ?? schema.oneOf
  if (options !== undefined) {
    return options.map((option) => schemaText(option, indent)).join(' | ')
  }
  const { type } = schema
  if (type === undefined) return ANYTHING
  const types = Array.isArray(type) ? type : [type]
  return types.map((each) => typeText(schema, each, indent)).join(' | ')
}

/** The shared shapes a schema names, each once, not those within them. */
export function shapesIn(value: unknown): string[] {
  const names = new Set<string>()
  const visit = (each: unknown): void => {
    if (typeof each !== 'object' || each === null) return
    for (const [key, inner] of Object.entries(each)) {
      const name =
        key === '$ref' && typeof inner === 'string'
          ? sharedName(inner)
          : undefined
      if (name !== undefined) names.add(name)
      visit(inner)
    }
  }
  visit(value)
  return [...names].sort((a, b) => a.localeCompare(b))
}
