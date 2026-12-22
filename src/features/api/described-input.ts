import { JSON_SCHEMA_REGISTRY } from '@orpc/zod/zod4'
import { z } from 'zod'

/** Zod's and oRPC's own types for JSON Schema differ only in keywords Zod never writes. */
type DescribedSchema = Parameters<
  typeof JSON_SCHEMA_REGISTRY.add<z.ZodUnknown>
>[1]

/**
 * An endpoint's input as the API layer sees it: typed for the client and
 * described in the OpenAPI document, but not checked, because the service does
 * all the validation (decision 12 of the API design).
 */
export function describedInput<TSchema extends z.ZodType>(
  schema: TSchema,
): z.ZodType<z.input<TSchema>, z.input<TSchema>> {
  const input = z.unknown()
  const { $schema: _dialect, ...description } = z.toJSONSchema(schema, {
    io: 'input',
  })
  JSON_SCHEMA_REGISTRY.add(input, description as DescribedSchema)
  return input as unknown as z.ZodType<z.input<TSchema>, z.input<TSchema>>
}
