import { z } from 'zod'

import { ValidationError } from '../errors.ts'

const DEFAULT_PORT = 6379
const MAX_PORT = 65_535

const valkeyEnvironmentSchema = z.object({
  VALKEY_HOST: z.string().min(1).default('127.0.0.1'),
  VALKEY_PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PORT)
    .default(DEFAULT_PORT),
  VALKEY_PASSWORD: z.string().min(1),
  /** Needed when Valkey is reached over a network others can listen on. */
  VALKEY_TLS: z.enum(['true', 'false']).default('false'),
  /** What this app's keys start with, so two installations can share one Valkey. */
  VALKEY_PREFIX: z
    .string()
    .regex(/^[\w-]+$/, 'it must be letters, digits, _ and -')
    .default('lemonify'),
})

export type ValkeyConfig = {
  host: string
  port: number
  password: string
  tls: boolean
  prefix: string
}

/** Only the web server uses Valkey, so only it reads these; workers and the CLI start without them. */
export function loadValkeyConfig(environment: NodeJS.ProcessEnv): ValkeyConfig {
  const parsed = valkeyEnvironmentSchema.safeParse(environment)
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    )
    throw new ValidationError(
      `The configuration is not valid. ${problems.join('; ')}`,
    )
  }
  const env = parsed.data
  return {
    host: env.VALKEY_HOST,
    port: env.VALKEY_PORT,
    password: env.VALKEY_PASSWORD,
    tls: env.VALKEY_TLS === 'true',
    prefix: env.VALKEY_PREFIX,
  }
}
