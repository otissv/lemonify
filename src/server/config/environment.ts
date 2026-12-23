import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'

import { ValidationError } from '../errors.ts'

const DEFAULT_ENV_FILE = '.env'
/** Names the settings file to read in place of `.env`: `pnpm test` and `pnpm e2e` each have one of their own. */
export const ENV_FILE_VARIABLE = 'LEMONIFY_ENV_FILE'

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

function readEnvFile(file: string, isRequired: boolean): NodeJS.ProcessEnv {
  try {
    return parseEnv(readFileSync(file, 'utf8'))
  } catch (error) {
    if (isMissingFile(error)) {
      if (!isRequired) return {}
      throw new ValidationError(
        `The settings file ${file} does not exist. Copy .env.example to it and fill it in.`,
      )
    }
    throw new ValidationError(
      `The settings file ${file} could not be read: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

/**
 * The settings the app starts with: the `.env` file in `cwd`, when there is
 * one, or the file `LEMONIFY_ENV_FILE` names, which must be there; never both.
 * The process environment goes over the file, so a variable that is set wins.
 */
export function readEnvironment(
  cwd: string = process.cwd(),
  environment: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const chosen = environment[ENV_FILE_VARIABLE]
  const file = path.resolve(cwd, chosen ?? DEFAULT_ENV_FILE)
  return { ...readEnvFile(file, chosen !== undefined), ...environment }
}
