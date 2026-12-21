import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  definitionWithInputLayer,
  definitionWithoutInputLayer,
} from '../../../migrations/input-layer-conversion'
import { inputLayerMigration } from '../../../migrations/20261128000100-input-layer'
import { MIGRATIONS } from '../../../migrations/index'
import { WorkflowDefinitionSchema } from '@/features/workflows/workflow'
import { createTestDatabase } from '../testing/test-database'
import type { TestDatabase } from '../testing/test-database'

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

function imageLayer(id: string, sourceId?: string, enabled = true) {
  return {
    id,
    kind: 'image-layer',
    enabled,
    ...SETTINGS,
    ...(sourceId === undefined ? {} : { sourceId }),
  }
}

/** A definition as the later pixel layer migration leaves it, which renames the image layer kind. */
function withPixelLayers(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value).replaceAll(
      '"kind":"image-layer"',
      '"kind":"pixel-layer"',
    ),
  )
}

function blur(id: string) {
  return { id, kind: 'sharp', op: 'blur', options: {}, enabled: true }
}

function group(id: string, steps: unknown[], enabled = true) {
  return { id, kind: 'group', enabled, steps }
}

function definition(steps: unknown[], inputs: string[] = []) {
  return {
    pipeline: { canvas: CANVAS, steps },
    canvasSize: 'match-input',
    inputs,
    output: OUTPUT,
  }
}

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c'
const D = '00000000-0000-4000-8000-00000000000d'

describe('a stored workflow given its input layer', () => {
  it('turns its first image layer that is on into the input layer, with its id and settings, at any depth', () => {
    const old = definition([
      imageLayer(A, 'src-off', false),
      group(B, [blur(C), { ...imageLayer(D), opacity: 40, name: 'Photo' }]),
    ])

    const converted = definitionWithInputLayer(old)

    expect(converted.pipeline.steps).toEqual([
      imageLayer(A, 'src-off', false),
      group(B, [
        blur(C),
        {
          id: D,
          kind: 'input-layer',
          enabled: true,
          ...SETTINGS,
          opacity: 40,
          name: 'Photo',
        },
      ]),
    ])
    expect(
      WorkflowDefinitionSchema.safeParse(withPixelLayers(converted)).success,
    ).toBe(true)
  })

  it('skips image layers under a group that is off', () => {
    const old = definition([group(B, [imageLayer(A)], false), imageLayer(D)])

    const converted = definitionWithInputLayer(old)

    expect(converted.pipeline.steps[0]).toEqual(
      group(B, [imageLayer(A)], false),
    )
    expect(converted.pipeline.steps[1]).toMatchObject({
      id: D,
      kind: 'input-layer',
    })
  })

  it('keeps the image the input layer had as the input image when the workflow had none', () => {
    expect(
      definitionWithInputLayer(definition([imageLayer(A, 'src-slot')])).inputs,
    ).toEqual(['src-slot'])
    expect(
      definitionWithInputLayer(
        definition([imageLayer(A, 'src-slot')], ['src-1']),
      ).inputs,
    ).toEqual(['src-1'])
  })

  it('adds an empty input layer first when it has no image layer that is on', () => {
    const converted = definitionWithInputLayer(definition([blur(C)]))

    expect(converted.pipeline.steps[0]).toMatchObject({
      kind: 'input-layer',
      enabled: true,
      ...SETTINGS,
    })
    expect(converted.pipeline.steps[1]).toEqual(blur(C))
    expect(
      WorkflowDefinitionSchema.safeParse(withPixelLayers(converted)).success,
    ).toBe(true)
  })

  it('leaves a workflow that already has its input layer as it is', () => {
    const current = definition([
      { id: A, kind: 'input-layer', enabled: true, ...SETTINGS },
    ])

    expect(definitionWithInputLayer(current)).toEqual(current)
  })

  it('turns the input layer back into an empty image layer when the migration is undone', () => {
    const current = definition([
      { id: A, kind: 'input-layer', enabled: true, ...SETTINGS },
      blur(C),
    ])

    expect(definitionWithoutInputLayer(current).pipeline.steps).toEqual([
      imageLayer(A),
      blur(C),
    ])
  })
})

describe('the input layer migration', () => {
  let test: TestDatabase
  const NOW = '2026-11-28T00:00:00.000Z'

  beforeEach(async () => {
    test = await createTestDatabase()
    await test.database('user').insert({
      id: 'u1',
      name: 'Ann',
      email: 'ann@example.com',
      emailVerified: true,
      createdAt: NOW,
      updatedAt: NOW,
    })
  })

  afterEach(async () => {
    await test.close()
  })

  async function storedWorkflow(id: string, stored: unknown): Promise<void> {
    await test.database('workflows').insert({
      id,
      owner_id: 'u1',
      name: id,
      definition: JSON.stringify(stored),
      revision: 3,
      history_cursor: 1,
      created_at: NOW,
      updated_at: NOW,
    })
    await test.database('workflow_history').insert({
      workflow_id: id,
      position: 0,
      patch: JSON.stringify({ forward: { type: 'x' }, inverse: { type: 'x' } }),
      created_at: NOW,
    })
  }

  it('runs after the schema', () => {
    expect(MIGRATIONS.indexOf(inputLayerMigration)).toBe(1)
  })

  it('gives every stored workflow, run and run snapshot an input layer, clears the Edit history of each workflow it changes, and changes nothing a second time', async () => {
    await storedWorkflow(
      'w-old',
      definition([imageLayer(A, 'src-slot'), blur(C)]),
    )
    await test.database('workflow_runs').insert({
      id: 'r1',
      workflow_id: 'w-old',
      owner_id: 'u1',
      definition: JSON.stringify(definition([imageLayer(A)], ['src-1'])),
      used: JSON.stringify({
        documents: {},
        workflows: { 'w-used': definition([blur(C)]) },
      }),
      state: 'done',
      created_at: NOW,
    })

    await inputLayerMigration.up(test.database)
    const once = await test.database('workflows').where({ id: 'w-old' }).first()
    await inputLayerMigration.up(test.database)
    const twice = await test
      .database('workflows')
      .where({ id: 'w-old' })
      .first()
    const run = await test.database('workflow_runs').where({ id: 'r1' }).first()
    const onceDefinition: unknown = JSON.parse(once.definition)
    const runDefinition: unknown = JSON.parse(run.definition)
    const runUsed = z
      .object({ workflows: z.record(z.string(), z.unknown()) })
      .parse(JSON.parse(run.used))

    expect(
      WorkflowDefinitionSchema.parse(onceDefinition).pipeline.steps[0],
    ).toMatchObject({
      id: A,
      kind: 'input-layer',
    })
    expect(WorkflowDefinitionSchema.parse(onceDefinition).inputs).toEqual([
      'src-slot',
    ])
    expect(once.history_cursor).toBe(0)
    expect(
      await test.database('workflow_history').where({ workflow_id: 'w-old' }),
    ).toEqual([])
    expect(JSON.parse(twice.definition)).toEqual(onceDefinition)
    expect(WorkflowDefinitionSchema.safeParse(runDefinition).success).toBe(true)
    expect(
      WorkflowDefinitionSchema.safeParse(runUsed.workflows['w-used']).success,
    ).toBe(true)
  })

  it('keeps the Edit history of a workflow it does not change', async () => {
    await storedWorkflow(
      'w-new',
      definition([{ id: A, kind: 'input-layer', enabled: true, ...SETTINGS }]),
    )

    await inputLayerMigration.up(test.database)

    expect(
      await test.database('workflow_history').where({ workflow_id: 'w-new' }),
    ).toHaveLength(1)
    expect(
      (await test.database('workflows').where({ id: 'w-new' }).first())
        .history_cursor,
    ).toBe(1)
  })
})
