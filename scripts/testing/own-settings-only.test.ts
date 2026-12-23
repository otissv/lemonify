// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { afterEach, beforeEach, expect, it } from 'vitest'
import { resolveConfig } from 'vite'

const ROOT = path.resolve(import.meta.dirname, '../..')
/** Where TanStack writes before it moves a file into place, which only works on one disk; git ignores it. */
const WORK = path.join(ROOT, '.tanstack')
const PROBE = 'LEMONIFY_LEAK_PROBE'

/** The least TanStack Start takes for an app. It writes its route tree beside them, so the test has files of its own. */
const APP = {
  'src/routes/__root.tsx': `import { createRootRoute } from '@tanstack/react-router'
export const Route = createRootRoute()
`,
  'src/router.tsx': `import { createRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
export const getRouter = () => createRouter({ routeTree })
`,
  'tsconfig.json': '{}',
  '.env': `${PROBE}=development\n`,
}

let root: string

beforeEach(async () => {
  await mkdir(WORK, { recursive: true })
  root = await mkdtemp(path.join(WORK, 'settings-'))
  await mkdir(path.join(root, 'src/routes'), { recursive: true })
  for (const [name, content] of Object.entries(APP)) {
    await writeFile(path.join(root, name), content)
  }
})

afterEach(async () => {
  delete process.env[PROBE]
  await rm(root, { recursive: true, force: true })
})

it.each(['serve', 'build'] as const)(
  'Vite does not put .env in the environment of the server it starts (%s), which would win over the settings file that server was given',
  async (command) => {
    const configFile = path.join(ROOT, 'vite.config.ts')
    await resolveConfig({ root, configFile, logLevel: 'silent' }, command)
    expect(process.env[PROBE]).toBeUndefined()
  },
)
