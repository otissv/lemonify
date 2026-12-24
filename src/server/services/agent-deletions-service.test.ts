// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import type { Actor } from '../domain/actor.ts'
import { ErrorKind } from '../errors.ts'
import { ApiHarness } from '../testing/api-harness.ts'
import { MOST_DELETED } from './agent-deletions-service.ts'
import type { AgentServices } from './agent-services.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }

let harness: ApiHarness
let services: AgentServices

beforeEach(async () => {
  harness = await ApiHarness.start(new Set())
  services = harness.forAgents
})

const newDocument = async (name: string, imageId?: string): Promise<string> => {
  const { id } = await services.documents.make(
    ANN,
    imageId === undefined
      ? { name, canvas: { width: 4, height: 3 } }
      : { name, sourceId: imageId },
  )
  return id
}

describe('deletions by agents', () => {
  it('says what would go by name, and deletes nothing yet', async () => {
    const ids = [await newDocument('One'), await newDocument('Two')]
    expect(
      await services.deletions.named(ANN, { kind: 'document', ids }),
    ).toEqual({
      kind: 'document',
      items: [
        { id: ids[0], name: 'One' },
        { id: ids[1], name: 'Two' },
      ],
    })
    expect(await services.documents.get(ANN, ids[0] ?? '')).toBeDefined()
  })

  it('asks about nothing when one of them is not there', async () => {
    const ids = [await newDocument('One'), 'none']
    await expect(
      services.deletions.named(ANN, { kind: 'document', ids }),
    ).rejects.toMatchObject({ kind: ErrorKind.NotFound })
  })

  it('deletes each kind through the service that keeps it', async () => {
    const workflow = await services.workflows.make(ANN, { name: 'Resize' })
    await harness.addImage('cat')
    const asked = [
      ['document', await newDocument('One')],
      ['workflow', workflow.id],
      ['image', 'cat'],
    ] as const
    for (const [kind, id] of asked) {
      expect(
        await services.deletions.delete(ANN, { kind, ids: [id, id] }),
      ).toEqual({ deleted: [id], refused: [] })
      await expect(
        services.deletions.named(ANN, { kind, ids: [id] }),
      ).rejects.toMatchObject({ kind: ErrorKind.NotFound })
    }
  })

  it('leaves an image a document uses, says why, and deletes the others', async () => {
    await harness.addImage('used')
    await harness.addImage('free')
    await newDocument('One', 'used')
    const report = await services.deletions.delete(ANN, {
      kind: 'image',
      ids: ['used', 'free'],
    })
    expect(report).toEqual({
      deleted: ['free'],
      refused: [{ id: 'used', reason: expect.stringContaining('One') }],
    })
  })

  it('reaches only the person’s own things', async () => {
    const id = await newDocument('One')
    const input = { kind: 'document', ids: [id] }
    await expect(services.deletions.named(BOB, input)).rejects.toMatchObject({
      kind: ErrorKind.NotFound,
    })
    expect((await services.deletions.delete(BOB, input)).deleted).toEqual([])
    expect(await services.documents.get(ANN, id)).toBeDefined()
  })

  it('takes no more than a person can read before they agree', async () => {
    const ids = Array.from({ length: MOST_DELETED + 1 }, (_, n) => String(n))
    await expect(
      services.deletions.named(ANN, { kind: 'document', ids }),
    ).rejects.toThrow(`Delete at most ${MOST_DELETED} things at a time.`)
  })
})
