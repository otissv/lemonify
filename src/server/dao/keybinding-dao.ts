import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'

export type KeybindingRecord = {
  ownerId: string
  /** Only what the User changed from the defaults. */
  overrides: KeybindingsFile
  updatedAt: string
}

/** Where each User's changed key bindings are kept: at most one record per User. */
export interface KeybindingDao {
  findByOwner(ownerId: string): Promise<KeybindingRecord | null>
  /**
   * Creates the record or replaces it whole, if the one held is still the one
   * last changed at `expected` (null: there is none). Returns whether it was
   * saved; of two saves on the same one, only the first is.
   */
  save(record: KeybindingRecord, expected: string | null): Promise<boolean>
  /** Removes the record on the same condition; a User with none has no changes. */
  deleteByOwner(ownerId: string, expected: string | null): Promise<boolean>
}
