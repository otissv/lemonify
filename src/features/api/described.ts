import { z } from 'zod'

/** The schemas that describe a value without checking it, by what stands in for them in a contract. */
const described = new Map<z.ZodType, z.ZodType>()

/** Every schema a contract only describes, for the OpenAPI document. */
export function describedSchemas(): ReadonlyMap<z.ZodType, z.ZodType> {
  return described
}

function describe<TValue>(
  schema: z.ZodType,
  value: z.ZodType,
): z.ZodType<TValue, TValue> {
  described.set(value, schema)
  return value as unknown as z.ZodType<TValue, TValue>
}

/**
 * An endpoint's input as the API layer sees it: typed for the client and
 * described in the OpenAPI document, but not checked, because the service does
 * all the validation (decision 12 of the API design).
 */
export function describedInput<TSchema extends z.ZodType>(
  schema: TSchema,
): z.ZodType<z.input<TSchema>, z.input<TSchema>> {
  return describe(schema, z.custom())
}

/**
 * An endpoint's answer, typed and described but not checked: the service made
 * it from what it checked already, and a document can be large. The contract
 * tests check every answer against its description.
 */
export function describedOutput<TSchema extends z.ZodType>(
  schema: TSchema,
): z.ZodType<z.output<TSchema>, z.output<TSchema>> {
  return describe(schema, z.custom())
}

/** The path of an endpoint about one thing. */
export const idParams = z.object({ id: z.string() })
