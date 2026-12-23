import { ValidationError } from '../errors.ts'
import { r2Config } from '../storage/r2-config.ts'
import type { R2Config } from '../storage/r2-config.ts'

const PURPOSE = 'e2e'

/**
 * The R2 bucket of the end-to-end run, which empties it as it starts. It is
 * refused unless its name says what it is for, since a settings file copied
 * from another environment would otherwise have that environment's files
 * removed.
 */
export function e2eBucket(environment: NodeJS.ProcessEnv): R2Config {
  const config = r2Config(environment)
  if (config.bucket.includes(PURPOSE)) return config
  throw new ValidationError(
    `R2_BUCKET: the end-to-end run empties its bucket, and ${config.bucket} is not named as one it may empty. Its name must have "${PURPOSE}" in it.`,
  )
}
