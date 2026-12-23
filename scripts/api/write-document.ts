/**
 * `pnpm api:document`: saves the OpenAPI document of the API as it is now, for
 * the tests to compare with. It refuses a change that would break an app
 * written for the saved one; `--allow-breaking` saves it all the same, which
 * the versioning rule in `docs/api-design.md` allows only before release.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { breakingChanges } from '@/features/api/breaking-changes'
import { API_VERSION } from '@/features/api/api-address'
import { apiContract } from '@/features/api/contract'
import { describeApi } from '@/server/api/openapi-document'

const FILE = path.resolve('docs', 'api', `openapi.v${API_VERSION}.json`)
const INDENT = 2

const document = await describeApi(apiContract)
const allowed = process.argv.includes('--allow-breaking')
const breaking = existsSync(FILE)
  ? breakingChanges(JSON.parse(readFileSync(FILE, 'utf8')), document)
  : []

if (breaking.length > 0 && !allowed) {
  console.error('These changes would break apps that use the API:')
  for (const change of breaking) console.error(`- ${change}`)
  console.error(
    'Nothing was saved. See the versioning rule in docs/api-design.md.',
  )
  process.exitCode = 1
} else {
  mkdirSync(path.dirname(FILE), { recursive: true })
  writeFileSync(FILE, `${JSON.stringify(document, null, INDENT)}\n`)
  console.log(`Saved ${path.relative(process.cwd(), FILE)}`)
}
