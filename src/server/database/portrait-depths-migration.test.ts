import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { portraitDepthsMigration } from '../../../migrations/20261212000100-portrait-depths'
import { MIGRATIONS } from '../../../migrations/index'
import { createTestDatabase } from '../testing/test-database'
import type { TestDatabase } from '../testing/test-database'

const NOW = '2026-12-12T00:00:00.000Z'
const CANVAS = { width: 10, height: 10, background: 'transparent' }
const FROM = 'a'.repeat(64)
const SETTINGS = { focus: 1, strength: 50, depthOfField: 0.15 }

function focus(depth?: unknown) {
  return {
    id: 'f',
    kind: 'portrait-focus',
    enabled: true,
    settings: SETTINGS,
    ...(depth === undefined ? {} : { depth }),
  }
}

function pipeline(depth?: unknown) {
  return { canvas: CANVAS, steps: [focus(depth)] }
}

async function read(
  test: TestDatabase,
  table: string,
  column: string,
): Promise<unknown> {
  const row = await test.database(table).first(column)
  const value: unknown = row?.[column]
  return typeof value === 'string' ? JSON.parse(value) : value
}

describe('the portrait depths migration (AI tools decision 40)', () => {
  let test: TestDatabase

  beforeEach(async () => {
    test = await createTestDatabase()
    const db = test.database
    await portraitDepthsMigration.down(db)
    await db('user').insert({
      id: 'u1',
      name: 'Ann',
      email: 'ann@example.com',
      emailVerified: true,
      createdAt: NOW,
      updatedAt: NOW,
    })
    await db('sources').insert({
      id: 's1',
      owner_id: 'u1',
      content_hash: 'b'.repeat(64),
      file_name: 'portrait-focus-depth.png',
      media_type: 'image/png',
      bytes: 10,
      width: 10,
      height: 10,
      created_at: NOW,
    })
    await db('documents').insert({
      id: 'd1',
      owner_id: 'u1',
      name: 'd1',
      pipeline: JSON.stringify(pipeline({ sourceId: 's1', from: FROM })),
      created_at: NOW,
      updated_at: NOW,
    })
    await db('document_operands').insert({ document_id: 'd1', source_id: 's1' })
    await db('history_entries').insert({
      document_id: 'd1',
      position: 0,
      patch: JSON.stringify({
        forward: {
          type: 'set-portrait-depth',
          stepId: 'f',
          depth: { sourceId: 's1', from: FROM },
        },
        inverse: { type: 'set-portrait-depth', stepId: 'f', depth: null },
      }),
      created_at: NOW,
    })
  })

  afterEach(async () => {
    await test.close()
  })

  it('runs after every migration before it', () => {
    const at = MIGRATIONS.indexOf(portraitDepthsMigration)
    expect(at).toBeGreaterThan(0)
    for (const earlier of MIGRATIONS.slice(0, at))
      expect(earlier.name < portraitDepthsMigration.name).toBe(true)
  })

  it('takes the library depths out of pipelines and patches, unlinks their images and keeps the images', async () => {
    await portraitDepthsMigration.up(test.database)

    expect(await read(test, 'documents', 'pipeline')).toEqual(pipeline())
    expect(await read(test, 'history_entries', 'patch')).toEqual({
      forward: { type: 'set-portrait-depth', stepId: 'f', depth: null },
      inverse: { type: 'set-portrait-depth', stepId: 'f', depth: null },
    })
    expect(await test.database('document_operands').select()).toEqual([])
    expect(await test.database('sources').pluck('id')).toEqual(['s1'])
    expect(await test.database.schema.hasTable('portrait_depths')).toBe(true)
  })
})
