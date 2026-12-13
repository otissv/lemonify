import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { pixelLayerMigration } from '../../../migrations/20261205000100-pixel-layer'
import { MIGRATIONS } from '../../../migrations/index'
import { portraitDepthsMigration } from '../../../migrations/20261212000100-portrait-depths'
import { createTestDatabase } from '../testing/test-database'
import type { TestDatabase } from '../testing/test-database'

const NOW = '2026-12-05T00:00:00.000Z'
const CANVAS = { width: 10, height: 10, background: 'transparent' }

function layer(id: string, kind: string, name?: string) {
  return { id, kind, enabled: true, ...(name === undefined ? {} : { name }) }
}

/** A pipeline with a layer at the top and one inside a group, and a step named as if it were the old kind. */
function pipeline(kind: string) {
  return {
    canvas: CANVAS,
    steps: [
      layer('a', kind),
      { id: 'g', kind: 'group', enabled: true, steps: [layer('b', kind)] },
      layer('c', 'input-layer', '"kind": "image-layer"'),
    ],
  }
}

function patch(kind: string) {
  return {
    forward: { type: 'add-step', step: layer('a', kind) },
    inverse: { type: 'remove-step', stepId: 'a' },
  }
}

function definition(kind: string) {
  return { pipeline: pipeline(kind), inputs: [] }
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

describe('the pixel layer migration (agent painting decision 12)', () => {
  let test: TestDatabase

  beforeEach(async () => {
    test = await createTestDatabase()
    const db = test.database
    await db('user').insert({
      id: 'u1',
      name: 'Ann',
      email: 'ann@example.com',
      emailVerified: true,
      createdAt: NOW,
      updatedAt: NOW,
    })
    await db('documents').insert({
      id: 'd1',
      owner_id: 'u1',
      name: 'd1',
      pipeline: JSON.stringify(pipeline('image-layer')),
      created_at: NOW,
      updated_at: NOW,
    })
    await db('history_entries').insert({
      document_id: 'd1',
      position: 0,
      patch: JSON.stringify(patch('image-layer')),
      created_at: NOW,
    })
    await db('workflows').insert({
      id: 'w1',
      owner_id: 'u1',
      name: 'w1',
      definition: JSON.stringify(definition('image-layer')),
      created_at: NOW,
      updated_at: NOW,
    })
    await db('workflow_history').insert({
      workflow_id: 'w1',
      position: 0,
      patch: JSON.stringify(patch('image-layer')),
      created_at: NOW,
    })
    await db('workflow_runs').insert({
      id: 'r1',
      workflow_id: 'w1',
      owner_id: 'u1',
      definition: JSON.stringify(definition('image-layer')),
      used: JSON.stringify({
        documents: { d2: pipeline('image-layer') },
        workflows: {},
      }),
      state: 'done',
      created_at: NOW,
    })
    await db('jobs').insert({
      id: 'j1',
      kind: 'render',
      owner_id: 'u1',
      pool: 'cpu',
      priority: 0,
      group_key: 'g',
      state: 'queued',
      payload: JSON.stringify({ pipeline: pipeline('image-layer') }),
      result: JSON.stringify({ step: layer('a', 'image-layer') }),
      created_at: NOW,
    })
    await db('keybindings').insert({
      owner_id: 'u1',
      bindings: JSON.stringify({
        version: 1,
        bindings: { 'edit.addImageLayer': ['alt+l'], 'edit.undo': ['mod+z'] },
      }),
      updated_at: NOW,
    })
  })

  afterEach(async () => {
    await test.close()
  })

  it('runs just before the portrait depths migration', () => {
    expect(MIGRATIONS[MIGRATIONS.indexOf(portraitDepthsMigration) - 1]).toBe(
      pixelLayerMigration,
    )
  })

  it('renames the kind everywhere it is stored, at any depth, and the action that adds one, leaving names people typed alone', async () => {
    await pixelLayerMigration.up(test.database)

    expect(await read(test, 'documents', 'pipeline')).toEqual(
      pipeline('pixel-layer'),
    )
    expect(await read(test, 'history_entries', 'patch')).toEqual(
      patch('pixel-layer'),
    )
    expect(await read(test, 'workflows', 'definition')).toEqual(
      definition('pixel-layer'),
    )
    expect(await read(test, 'workflow_history', 'patch')).toEqual(
      patch('pixel-layer'),
    )
    expect(await read(test, 'workflow_runs', 'definition')).toEqual(
      definition('pixel-layer'),
    )
    expect(await read(test, 'workflow_runs', 'used')).toEqual({
      documents: { d2: pipeline('pixel-layer') },
      workflows: {},
    })
    expect(await read(test, 'jobs', 'payload')).toEqual({
      pipeline: pipeline('pixel-layer'),
    })
    expect(await read(test, 'jobs', 'result')).toEqual({
      step: layer('a', 'pixel-layer'),
    })
    expect(await read(test, 'keybindings', 'bindings')).toEqual({
      version: 1,
      bindings: { 'edit.addPixelLayer': ['alt+l'], 'edit.undo': ['mod+z'] },
    })
  })

  it('changes nothing a second time, and down gives back what was stored', async () => {
    await pixelLayerMigration.up(test.database)
    await pixelLayerMigration.up(test.database)
    expect(await read(test, 'documents', 'pipeline')).toEqual(
      pipeline('pixel-layer'),
    )

    await pixelLayerMigration.down(test.database)

    expect(await read(test, 'documents', 'pipeline')).toEqual(
      pipeline('image-layer'),
    )
    expect(await read(test, 'keybindings', 'bindings')).toEqual({
      version: 1,
      bindings: { 'edit.addImageLayer': ['alt+l'], 'edit.undo': ['mod+z'] },
    })
  })
})
