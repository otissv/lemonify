// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const SOURCE = path.resolve('src')
const THIS_TEST = path.join('server', 'http', 'server-fns.test.ts')
const WAY_AROUND = /\bcreateServerFn\b/

describe('the website', () => {
  it('reaches the server only through the API, so an app can do all that it does', () => {
    const files = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    const offenders = files.filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        file !== THIS_TEST &&
        WAY_AROUND.test(readFileSync(path.join(SOURCE, file), 'utf8')),
    )
    expect(files.length).toBeGreaterThan(0)
    expect(offenders).toEqual([])
  })

  it('has no route under /api beside the API and signing in', () => {
    const routes = readdirSync(path.join(SOURCE, 'routes', 'api'), {
      recursive: true,
      encoding: 'utf8',
    }).filter((file) => file.endsWith('.ts'))
    expect(routes.sort()).toEqual([
      '$.ts',
      path.join('auth', '$.ts'),
      'v1.$.ts',
    ])
  })
})
