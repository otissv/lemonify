import { OpenAPIGenerator } from '@orpc/openapi'
import type { JSONSchema } from '@orpc/openapi'
import type { AnyContractRouter, OpenAPI } from '@orpc/contract'
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4'
import { z } from 'zod'

import { API_PREFIX, API_VERSION } from '@/features/api/api-address'
import { ERROR_CODES, isErrorCode } from '@/features/api/error-codes'
import type { ErrorCode } from '@/features/api/error-codes'
import { failureSchema } from '@/features/api/failure'

import { registerDescriptions, withSharedSchemas } from './api-schemas.ts'

const DESCRIPTION =
  'Every answer carries X-Request-Id. Every refusal and failure has the same shape: a message for people in error, a fixed code to act on, the value that was wrong in field, and the request id. An app must take a code it does not know by its status, and pass over a kind of layer, step or change it does not know.'

function describeCodes(codes: ReadonlyArray<ErrorCode>): string {
  return codes.map((code) => `${code}: ${ERROR_CODES[code].meaning}`).join('\n')
}

/** The answer for one status, with only the codes that have it. */
function failureFor(codes: ReadonlyArray<ErrorCode>): JSONSchema {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(
    failureSchema.extend({
      code: z.enum(codes as [ErrorCode, ...ErrorCode[]]),
    }),
  )
  const { properties, ...rest } = schema
  const code = {
    ...Object(properties?.code),
    description: describeCodes(codes),
  }
  return { ...rest, properties: { ...properties, code } } as JSONSchema
}

/** The OpenAPI document of a contract: every endpoint, what it takes and all it can answer. */
export async function describeApi(
  contract: AnyContractRouter,
): Promise<OpenAPI.Document> {
  const generator = new OpenAPIGenerator({
    // A schema with a description of its own checks nothing itself, which would be written as `not: {}` beside it.
    schemaConverters: [
      new ZodToJsonSchemaConverter({ unsupportedJsonSchema: {} }),
    ],
  })
  registerDescriptions()
  const document = await generator.generate(contract, {
    info: { title: 'Lemonify', version: API_VERSION, description: DESCRIPTION },
    servers: [{ url: API_PREFIX }],
    security: [{ session: [] }],
    components: {
      securitySchemes: {
        session: {
          type: 'apiKey',
          in: 'cookie',
          name: 'better-auth.session_token',
          description: 'The cookie the website has after signing in.',
        },
      },
    },
    customErrorResponseBodySchema: (definitions) => {
      const codes: ErrorCode[] = []
      for (const [code] of definitions) if (isErrorCode(code)) codes.push(code)
      return failureFor(codes)
    },
  })
  return withSharedSchemas(document)
}
