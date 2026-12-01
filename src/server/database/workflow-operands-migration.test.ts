import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { workflowOperandsMigration } from '../../../migrations/20261128000200-workflow-operands'
import { MIGRATIONS } from '../../../migrations/index'
import { createTestDatabase, insertTestUser } from '../testing/test-database'
import type { TestDatabase } from '../testing/test-database'

const T0 = '2026-01-01T00:00:00.000Z'
const SETTINGS = {
  opacity: 100,
  blend: 'normal',
  fit: 'inside',
  scale: 100,
  rotation: 0,
  anchor: 'centre',
  x: 0,
  y: 0,
}
const CANVAS = { width: 10, height: 10, background: 'transparent' }
const OUTPUT = {
  format: 'original',
  options: {},
  keepMetadata: false,
  widths: [],
  suffix: '',
}

function step(id: string, rest: Record<string, unknown>) {
  return {
    id: `00000000-0000-4000-8000-${id.padStart(12, '0')}`,
    enabled: true,
    ...rest,
  }
}

function definition(steps: unknown[], inputs: string[]) {
  return {
    pipeline: { canvas: CANVAS, steps },
    canvasSize: 'match-input',
    inputs,
    output: OUTPUT,
  }
}

let test: TestDatabase

beforeEach(async () => {
  test = await createTestDatabase()
  await insertTestUser(test.database, 'ann')
  for (const id of ['in', 'layer', 'deep', 'operand', 'join', 'composite']) {
    await test.database('sources').insert({
      id,
      owner_id: 'ann',
      content_hash: `hash-${id}`,
      file_name: `${id}.png`,
      media_type: 'image/png',
      bytes: 1,
      width: 1,
      height: 1,
      created_at: T0,
    })
  }
})

afterEach(async () => {
  await test.close()
})

async function workflow(id: string, stored: unknown): Promise<void> {
  await test.database('workflows').insert({
    id,
    owner_id: 'ann',
    name: id,
    definition: JSON.stringify(stored),
    created_at: T0,
    updated_at: T0,
  })
}

async function links(): Promise<Array<[string, string]>> {
  const rows: Array<{ workflow_id: string; source_id: string }> = await test
    .database('workflow_operands')
    .orderBy(['workflow_id', 'source_id'])
  const pairs: Array<[string, string]> = []
  for (const row of rows) pairs.push([row.workflow_id, row.source_id])
  return pairs
}

describe('the workflow operands migration', () => {
  it('runs after the input layer migration', () => {
    expect(MIGRATIONS.indexOf(workflowOperandsMigration)).toBe(2)
  })

  it('links each stored workflow to every image it uses, at any depth, and skips images that are gone', async () => {
    await workflowOperandsMigration.down(test.database)
    await workflow(
      'w1',
      definition(
        [
          step('1', { kind: 'input-layer', ...SETTINGS }),
          step('2', { kind: 'image-layer', sourceId: 'layer', ...SETTINGS }),
          step('3', {
            kind: 'group',
            steps: [
              step('4', {
                kind: 'workflow-layer',
                workflowId: 'w2',
                sourceId: 'deep',
                ...SETTINGS,
              }),
              step('5', {
                kind: 'sharp',
                op: 'boolean',
                options: { operand: 'operand', operator: 'and' },
              }),
            ],
          }),
          step('6', {
            kind: 'sharp',
            op: 'joinChannel',
            options: { images: ['join', 'gone'] },
          }),
          step('7', {
            kind: 'sharp',
            op: 'composite',
            options: { images: [{ input: 'composite' }] },
          }),
          step('8', { kind: 'document-layer', documentId: 'd1', ...SETTINGS }),
        ],
        ['in', 'in', 'missing'],
      ),
    )
    await workflow('w2', definition([], []))

    await workflowOperandsMigration.up(test.database)

    expect(await links()).toEqual([
      ['w1', 'composite'],
      ['w1', 'deep'],
      ['w1', 'in'],
      ['w1', 'join'],
      ['w1', 'layer'],
      ['w1', 'operand'],
    ])
    await expect(
      test.database('sources').where({ id: 'in' }).delete(),
    ).rejects.toThrow()
  })

  it('takes the links away when undone', async () => {
    await workflowOperandsMigration.down(test.database)
    expect(await test.database.schema.hasTable('workflow_operands')).toBe(false)
  })
})
