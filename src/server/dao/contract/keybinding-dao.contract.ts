import { describe, expect, it } from 'vitest'

import type { KeybindingDao, KeybindingRecord } from '../keybinding-dao.ts'

export type KeybindingDaoFixture = {
  dao: KeybindingDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const FIRST = '2026-01-01T00:00:00.000Z'
const SECOND = '2026-02-01T00:00:00.000Z'

function record(
  ownerId: string,
  bindings: Record<string, string[]>,
  updatedAt = FIRST,
): KeybindingRecord {
  return { ownerId, overrides: { version: 1, bindings }, updatedAt }
}

/** Every KeybindingDao implementation must pass these. */
export function keybindingDaoContract(
  implementation: string,
  create: () => Promise<KeybindingDaoFixture>,
): void {
  describe(`KeybindingDao contract: ${implementation}`, () => {
    it('finds nothing for a User who has changed nothing', async () => {
      const { dao, seedUser, close } = await create()
      await seedUser('ann')
      expect(await dao.findByOwner('ann')).toBeNull()
      await close()
    })

    it('saves a record and finds it again', async () => {
      const { dao, seedUser, close } = await create()
      await seedUser('ann')
      await dao.save(
        record('ann', { 'edit.redo': ['alt+r'], 'edit.undo': [] }),
        null,
      )
      expect(await dao.findByOwner('ann')).toEqual(
        record('ann', { 'edit.redo': ['alt+r'], 'edit.undo': [] }),
      )
      await close()
    })

    it('replaces the whole record when it is saved again', async () => {
      const { dao, seedUser, close } = await create()
      await seedUser('ann')
      await dao.save(record('ann', { 'edit.redo': ['alt+r'] }), null)
      await dao.save(record('ann', { 'view.fit': ['alt+z'] }, SECOND), FIRST)
      expect(await dao.findByOwner('ann')).toEqual(
        record('ann', { 'view.fit': ['alt+z'] }, SECOND),
      )
      await close()
    })

    it('saves and deletes nothing when the record is not the one expected', async () => {
      const { dao, seedUser, close } = await create()
      await seedUser('ann')
      const held = record('ann', { 'edit.redo': ['alt+r'] })
      const later = record('ann', { 'view.fit': ['alt+z'] }, SECOND)
      expect(await dao.save(held, SECOND)).toBe(false)
      expect(await dao.save(held, null)).toBe(true)
      expect(await dao.save(later, null)).toBe(false)
      expect(await dao.save(later, SECOND)).toBe(false)
      expect(await dao.deleteByOwner('ann', null)).toBe(false)
      expect(await dao.deleteByOwner('ann', SECOND)).toBe(false)
      expect(await dao.findByOwner('ann')).toEqual(held)
      await close()
    })

    it('lets only one of two saves at once on the same record through', async () => {
      const { dao, seedUser, close } = await create()
      await seedUser('ann')
      const saves = await Promise.all([
        dao.save(record('ann', { 'edit.redo': ['alt+r'] }), null),
        dao.save(record('ann', { 'view.fit': ['alt+z'] }, SECOND), null),
      ])
      expect(saves.filter(Boolean)).toHaveLength(1)
      await close()
    })

    it('keeps each User’s record apart', async () => {
      const { dao, seedUser, close } = await create()
      await seedUser('ann')
      await seedUser('bob')
      await dao.save(record('ann', { 'edit.redo': ['alt+r'] }), null)
      expect(await dao.findByOwner('bob')).toBeNull()
      await dao.save(record('bob', { 'edit.redo': ['alt+t'] }), null)
      expect((await dao.findByOwner('ann'))?.overrides.bindings).toEqual({
        'edit.redo': ['alt+r'],
      })
      await close()
    })

    it('deletes a record, and deleting none is not an error', async () => {
      const { dao, seedUser, close } = await create()
      await seedUser('ann')
      await dao.save(record('ann', { 'edit.redo': ['alt+r'] }), null)
      expect(await dao.deleteByOwner('ann', FIRST)).toBe(true)
      expect(await dao.findByOwner('ann')).toBeNull()
      expect(await dao.deleteByOwner('ann', null)).toBe(true)
      await close()
    })

    it('does not hand out the stored object itself', async () => {
      const { dao, seedUser, close } = await create()
      await seedUser('ann')
      await dao.save(record('ann', { 'edit.redo': ['alt+r'] }), null)
      const found = await dao.findByOwner('ann')
      found?.overrides.bindings['edit.redo']?.push('alt+q')
      expect((await dao.findByOwner('ann'))?.overrides.bindings).toEqual({
        'edit.redo': ['alt+r'],
      })
      await close()
    })
  })
}
