// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'

const API_ROUTES = path.resolve(__dirname, '..', '..', 'routes', 'api')
const SERVES_A_PICTURE =
  /immutable: true|=>\s*(?:tileResponse|pyramidInfoResponse)\(/
const ROUTE_LIMIT = /protectedRoute<[^>]*>\(\s*'(\w+)'/

describe('picture routes', () => {
  it('each use the picture limit, so loading pictures cannot use up the limit on actions', () => {
    const limits: Record<string, string | undefined> = {}
    for (const file of readdirSync(API_ROUTES)) {
      if (!file.endsWith('.ts')) continue
      const text = readFileSync(path.join(API_ROUTES, file), 'utf8')
      if (SERVES_A_PICTURE.test(text))
        limits[file] = ROUTE_LIMIT.exec(text)?.[1]
    }

    expect(Object.keys(limits)).toContain(
      'preview-copies.sources.$id.tiles.$tile.ts',
    )
    const offenders = Object.entries(limits).filter(
      ([, limit]) => limit !== 'picture',
    )
    expect(offenders).toEqual([])
  })

  it('count the file of a library image as a picture too', () => {
    expect(apiContract.images.file['~orpc'].meta).toMatchObject({
      kind: 'picture',
    })
  })
})
