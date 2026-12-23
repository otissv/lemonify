import type { AnyContractRouter, OpenAPI } from '@orpc/contract'
import { z } from 'zod'

import { API_PREFIX } from '@/features/api/api-address'
import {
  CHANGE_CODES,
  FULL_ACCESS_CODES,
  REPEAT_CODES,
  REQUEST_ID_HEADER,
  SHARED_CODES,
  SIGNED_IN_CODES,
} from '@/features/api/endpoint'
import { failureSchema } from '@/features/api/failure'

import { addressesOf, isAt } from '../api/api-addresses.ts'
import type { Api } from '../api/api-server.ts'
import { SHARED } from '../api/api-schemas.ts'
import { describeApi } from '../api/openapi-document.ts'

const FIRST_ERROR_STATUS = 400
const JSON_TYPE = 'application/json'
/** Codes any endpoint can answer with; the shared checks have tests of their own. */
const COMMON: ReadonlySet<string> = new Set([
  ...SHARED_CODES,
  ...SIGNED_IN_CODES,
  ...CHANGE_CODES,
  ...FULL_ACCESS_CODES,
  ...REPEAT_CODES,
])

type Described = {
  /** Such as `PUT /keybindings`. */
  name: string
  method: string
  path: string
  responses: OpenAPI.ResponsesObject
}

function operationsOf(document: OpenAPI.Document): Described[] {
  const operations: Described[] = []
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const [method, operation] of Object.entries(item ?? {})) {
      const { responses = {} } = operation as OpenAPI.OperationObject
      const name = `${method.toUpperCase()} ${path}`
      operations.push({ name, method: method.toUpperCase(), path, responses })
    }
  }
  return operations
}

function jsonSchemaOf(
  response: OpenAPI.ResponsesObject[string] | undefined,
): object | undefined {
  if (response === undefined || !('content' in response)) return undefined
  return response.content?.[JSON_TYPE]?.schema
}

/** The codes a document lists for one status of an endpoint. */
function codesIn(schema: object | undefined): string[] {
  const parsed = z
    .object({
      properties: z.object({ code: z.object({ enum: z.array(z.string()) }) }),
    })
    .safeParse(schema)
  return parsed.success ? parsed.data.properties.code.enum : []
}

/**
 * An API whose every answer is checked against its OpenAPI document as a test
 * uses it: the status is one the document lists, the body fits its schema, and
 * a refusal has a code it names. It remembers what was answered, so a test can
 * say that nothing the document promises was left untried.
 */
export class DescribedApi {
  readonly #api: Api
  readonly #operations: ReadonlyArray<Described>
  readonly #seen: Set<string>
  readonly #shared: object
  readonly #shapes = new WeakMap<object, z.ZodType>()

  private constructor(api: Api, document: OpenAPI.Document, seen: Set<string>) {
    this.#api = api
    this.#operations = operationsOf(document)
    this.#shared = document.components?.schemas ?? {}
    this.#seen = seen
  }

  /** `seen` is shared between the APIs of one test file, each test having its own API. */
  static async of(
    contract: AnyContractRouter,
    api: Api,
    seen: Set<string> = new Set(),
  ): Promise<DescribedApi> {
    return new DescribedApi(api, await describeApi(contract), seen)
  }

  async handle(request: Request, address: string): Promise<Response> {
    const { method, url } = request
    const response = await this.#api.handle(request, address)
    if (response.headers.get(REQUEST_ID_HEADER) === null) {
      throw new Error('The answer has no request id.')
    }
    const path = new URL(url).pathname.slice(API_PREFIX.length)
    const operation = this.#operations.find(
      (each) => each.method === method && isAt(each.path, path),
    )
    if (operation === undefined) {
      failureSchema.parse(await response.clone().json())
      return response
    }
    await this.#check(operation, response)
    return response
  }

  /** What the document promises of these parts of the contract and no test had answered: each endpoint's success and each of its own codes. */
  untried(...parts: AnyContractRouter[]): string[] {
    const names = new Set(
      parts.flatMap(addressesOf).map(({ method, path }) => `${method} ${path}`),
    )
    const untried: string[] = []
    for (const { name, responses } of this.#operations) {
      if (!names.has(name)) continue
      for (const [status, response] of Object.entries(responses)) {
        if (Number(status) < FIRST_ERROR_STATUS) {
          if (!this.#seen.has(`${name} ${status}`)) {
            untried.push(`${name} ${status}`)
          }
          continue
        }
        for (const code of codesIn(jsonSchemaOf(response))) {
          const each = `${name} ${code}`
          if (!COMMON.has(code) && !this.#seen.has(each)) untried.push(each)
        }
      }
    }
    return untried
  }

  /** The schema with the document's shared ones where Zod looks for them, made once. */
  #shaped(schema: object): z.ZodType {
    const known = this.#shapes.get(schema)
    if (known !== undefined) return known
    const local = JSON.parse(
      JSON.stringify({ ...schema, $defs: this.#shared }).replaceAll(
        SHARED,
        '#/$defs/',
      ),
    )
    const shaped = z.fromJSONSchema(local)
    this.#shapes.set(schema, shaped)
    return shaped
  }

  async #check({ name, responses }: Described, response: Response) {
    const { status } = response
    const described = responses[String(status)]
    if (described === undefined) {
      throw new Error(`${name} answered ${status}, which it does not describe.`)
    }
    const schema = jsonSchemaOf(described)
    if (schema === undefined) {
      this.#seen.add(`${name} ${status}`)
      return
    }
    const body: unknown = await response.clone().json()
    const checked = this.#shaped(schema).safeParse(body)
    if (!checked.success) {
      throw new Error(
        `${name} answered ${status} with what it does not describe: ${checked.error.message}`,
      )
    }
    this.#seen.add(`${name} ${status}`)
    if (status >= FIRST_ERROR_STATUS) {
      this.#seen.add(`${name} ${failureSchema.parse(body).code}`)
    }
  }
}
