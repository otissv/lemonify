import { z } from 'zod'

import { ValidationError } from '../errors.ts'

const R2_PREFIX = 'R2_'

/** A setting that is left blank counts as not set. */
const blankIsUnset = (value: unknown): unknown =>
  typeof value === 'string' ? value.trim() || undefined : value

const setting = z.preprocess(blankIsUnset, z.string().optional())

const settingsSchema = z.object({
  ACCOUNT_ID: setting,
  ACCESS_KEY_ID: setting,
  SECRET_ACCESS_KEY: setting,
  BUCKET: setting,
  /** The address of the account's storage, when it is not the usual one, such as a bucket kept in the EU. */
  ENDPOINT: z.preprocess(blankIsUnset, z.url().optional()),
})

type Settings = z.output<typeof settingsSchema>

export type R2Config = {
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

function readSettings(environment: NodeJS.ProcessEnv): Settings {
  const named: Record<string, string | undefined> = {}
  for (const name of Object.keys(settingsSchema.shape)) {
    named[name] = environment[`${R2_PREFIX}${name}`]
  }
  const parsed = settingsSchema.safeParse(named)
  if (parsed.success) return parsed.data
  throw new ValidationError(
    `The configuration is not valid. ${R2_PREFIX}ENDPOINT: it must be a web address.`,
  )
}

function endpointOf({ ENDPOINT, ACCOUNT_ID }: Settings): string | undefined {
  if (ENDPOINT !== undefined) return ENDPOINT
  if (ACCOUNT_ID === undefined) return undefined
  return `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`
}

/**
 * The Cloudflare R2 bucket files are kept in. There is nowhere else to keep
 * them, so a setting that is missing stops the app as it starts.
 */
export function r2Config(environment: NodeJS.ProcessEnv): R2Config {
  const settings = readSettings(environment)
  const endpoint = endpointOf(settings)
  const { ACCESS_KEY_ID, SECRET_ACCESS_KEY, BUCKET } = settings
  if (
    endpoint !== undefined &&
    ACCESS_KEY_ID !== undefined &&
    SECRET_ACCESS_KEY !== undefined &&
    BUCKET !== undefined
  ) {
    return {
      endpoint,
      bucket: BUCKET,
      accessKeyId: ACCESS_KEY_ID,
      secretAccessKey: SECRET_ACCESS_KEY,
    }
  }
  const missing: string[] = []
  if (endpoint === undefined) missing.push(`${R2_PREFIX}ACCOUNT_ID`)
  for (const name of [
    'ACCESS_KEY_ID',
    'SECRET_ACCESS_KEY',
    'BUCKET',
  ] as const) {
    if (settings[name] === undefined) missing.push(`${R2_PREFIX}${name}`)
  }
  throw new ValidationError(
    `The configuration is not valid. Files are kept in a Cloudflare R2 bucket, and its settings are missing: ${missing.join(', ')}.`,
  )
}

/** The settings that point another process (a worker, a CLI command, a test) at the bucket in `config`. */
export function r2Environment(config: R2Config): Record<string, string> {
  return {
    R2_ENDPOINT: config.endpoint,
    R2_ACCESS_KEY_ID: config.accessKeyId,
    R2_SECRET_ACCESS_KEY: config.secretAccessKey,
    R2_BUCKET: config.bucket,
  }
}
