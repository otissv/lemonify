import type { KeybindingDao, KeybindingRecord } from '../keybinding-dao.ts'

export class MemoryKeybindingDao implements KeybindingDao {
  readonly #records = new Map<string, KeybindingRecord>()

  async findByOwner(ownerId: string): Promise<KeybindingRecord | null> {
    const found = this.#records.get(ownerId)
    return found === undefined ? null : structuredClone(found)
  }

  async save(
    record: KeybindingRecord,
    expected: string | null,
  ): Promise<boolean> {
    if (!this.#isAt(record.ownerId, expected)) return false
    this.#records.set(record.ownerId, structuredClone(record))
    return true
  }

  async deleteByOwner(
    ownerId: string,
    expected: string | null,
  ): Promise<boolean> {
    if (!this.#isAt(ownerId, expected)) return false
    this.#records.delete(ownerId)
    return true
  }

  #isAt(ownerId: string, expected: string | null): boolean {
    return (this.#records.get(ownerId)?.updatedAt ?? null) === expected
  }
}
