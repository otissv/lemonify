import { OpenAPIGenerator } from '@orpc/openapi'
import type { JSONSchema } from '@orpc/openapi'
import type { AnyContractRouter, OpenAPI } from '@orpc/contract'
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4'
import { z } from 'zod'

import { guideMarkdown } from '@/features/api-docs/api-guide'
import { API_PREFIX, API_VERSION } from '@/features/api/api-address'
import { KEY_SECURITY, SESSION_SECURITY } from '@/features/api/endpoint'
import { ERROR_CODES, isErrorCode } from '@/features/api/error-codes'
import type { ErrorCode } from '@/features/api/error-codes'
import { failureSchema } from '@/features/api/failure'

import { registerDescriptions, withSharedSchemas } from './api-schemas.ts'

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
    info: {
      title: 'Lemonify',
      version: API_VERSION,
      description: guideMarkdown(),
    },
    servers: [{ url: API_PREFIX }],
    security: [{ [KEY_SECURITY]: [] }, { [SESSION_SECURITY]: [] }],
    components: {
      securitySchemes: {
        [KEY_SECURITY]: {
          type: 'http',
          scheme: 'bearer',
          description:
            'An API key, made on the website or with the command line. A read only key is refused by every endpoint that changes something.',
        },
        [SESSION_SECURITY]: {
          type: 'apiKey',
          in: 'cookie',
          name: 'lemonify.session_token',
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
