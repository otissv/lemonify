import { z } from 'zod'

import { ValidationError } from '../errors.ts'

/** A setting that is left blank counts as not set. */
const setting = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() || undefined : value),
  z.string().optional(),
)

const r2EnvironmentSchema = z.object({
  R2_ACCOUNT_ID: setting,
  R2_ACCESS_KEY_ID: setting,
  R2_SECRET_ACCESS_KEY: setting,
  R2_BUCKET: setting,
  /** The address of the account's storage, when it is not the usual one, such as a bucket kept in the EU. */
  R2_ENDPOINT: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    z.url().optional(),
  ),
})

export type R2Config = {
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

const REQUIRED = [
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
] as const

/** Where files are kept in Cloudflare R2, or null when no R2 setting is set and they stay in the data folder. */
export function r2Config(environment: NodeJS.ProcessEnv): R2Config | null {
  const parsed = r2EnvironmentSchema.safeParse(environment)
  if (!parsed.success) {
    throw new ValidationError(
      'The configuration is not valid. R2_ENDPOINT: it must be a web address.',
    )
  }
  const env = parsed.data
  if (Object.values(env).every((value) => value === undefined)) return null
  const {
    R2_ACCOUNT_ID: accountId,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_BUCKET: bucket,
  } = env
  if (
    accountId === undefined ||
    accessKeyId === undefined ||
    secretAccessKey === undefined ||
    bucket === undefined
  ) {
    const missing = REQUIRED.filter((name) => env[name] === undefined)
    throw new ValidationError(
      `The configuration is not valid. Files are kept in R2 only when all its settings are set; missing: ${missing.join(', ')}.`,
    )
  }
  return {
    endpoint:
      env.R2_ENDPOINT ?? `https://${accountId}.r2.cloudflarestorage.com`,
    bucket,
    accessKeyId,
    secretAccessKey,
  }
}
