import { beforeEach, afterEach, describe, expect, it } from 'vitest'

import { createLutStep } from '@/features/luts/lut-step'
import { createGroupStep } from '@/features/pipeline/pipeline'
import { createWorkflow } from '@/features/workflows/workflow'
import { pipelineOf } from '@/test/pipelines'

import { ConflictError } from '../../errors.ts'
import type { DocumentDao } from '../document-dao.ts'
import type { LutDao, LutRecord } from '../lut-dao.ts'
import type { WorkflowDao } from '../workflow-dao.ts'
import { documentRecord } from './library-dao.contract.ts'
import { workflow } from './workflow-dao.contract.ts'

export type LutFixture = {
  luts: LutDao
  documents: DocumentDao
  workflows: WorkflowDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const ID = '00000000-0000-4000-8000-000000000001'

function lut(overrides: Partial<LutRecord> = {}): LutRecord {
  return {
    id: ID,
    ownerId: 'ann',
    contentHash: 'a'.repeat(64),
    name: 'Warm',
    dimension: 3,
    size: 33,
    bytes: 431_280,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function definitionWith(lutId: string) {
  const { pipeline, inputs, output, canvasSize } = createWorkflow('With LUT')
  return {
    pipeline: {
      ...pipeline,
      steps: [...pipeline.steps, createLutStep(lutId)],
    },
    inputs,
    output,
    canvasSize,
  }
}

/** Every LutDao, with the DocumentDao and WorkflowDao that link its LUTs, must pass these. */
export function lutDaoContract(
  implementation: string,
  create: () => Promise<LutFixture>,
): void {
  describe(`LutDao (${implementation})`, () => {
    let fixture: LutFixture

    beforeEach(async () => {
      fixture = await create()
      await fixture.seedUser('ann')
      await fixture.seedUser('bea')
      await fixture.luts.insert(lut())
    })

    afterEach(async () => {
      await fixture.close()
    })

    it('keeps one of a LUT added twice by a person, and one each for two people', async () => {
      const again = await fixture.luts.insert(
        lut({ id: ID.replace(/1$/, '2'), name: 'Other' }),
      )
      const theirs = await fixture.luts.insert(
        lut({ id: ID.replace(/1$/, '3'), ownerId: 'bea' }),
      )

      expect(again).toEqual({ lut: lut(), created: false })
      expect(theirs.created).toBe(true)
      expect(await fixture.luts.countByHash(lut().contentHash)).toBe(2)
      expect(await fixture.luts.listByOwner('ann')).toEqual([lut()])
    })

    it('lists the newest first', async () => {
      const newer = lut({
        id: ID.replace(/1$/, '4'),
        contentHash: 'b'.repeat(64),
        createdAt: '2026-02-01T00:00:00.000Z',
      })
      await fixture.luts.insert(newer)

      expect(await fixture.luts.listByOwner('ann')).toEqual([newer, lut()])
    })

    it('forgets a LUT nothing uses', async () => {
      await fixture.luts.delete(ID)
      expect(await fixture.luts.findById(ID)).toBeNull()
    })

    it('refuses to forget a LUT a document uses, even inside a group, and says which documents do', async () => {
      const pipeline = pipelineOf(createGroupStep([createLutStep(ID)]))
      await fixture.documents.insert(documentRecord({ pipeline }), [])

      expect(await fixture.documents.listByLut(ID)).toMatchObject([
        { id: 'doc-1' },
      ])
      await expect(fixture.luts.delete(ID)).rejects.toThrow(ConflictError)
    })

    it('refuses to forget a LUT a workflow uses, and says which workflows do', async () => {
      await fixture.workflows.insert(
        workflow({ definition: definitionWith(ID) }),
      )

      expect(await fixture.workflows.listByLut(ID)).toMatchObject([
        { id: 'wf-1' },
      ])
      await expect(fixture.luts.delete(ID)).rejects.toThrow(ConflictError)
    })
  })
}
