import type {
  AgentAccessDao,
  AgentRecord,
  NewApproval,
} from '../agent-access-dao.ts'

export class MemoryAgentAccessDao implements AgentAccessDao {
  readonly #records = new Map<string, AgentRecord>()
  readonly #names = new Map<string, string>()

  /** Makes an agent known, as Better Auth does when it first asks to sign in. */
  addAgent(address: string, name: string): void {
    this.#names.set(address, name)
  }

  async listByOwner(ownerId: string): Promise<AgentRecord[]> {
    return [...this.#records.values()]
      .filter((record) => record.ownerId === ownerId)
      .sort(
        (a, b) =>
          b.approvedAt.localeCompare(a.approvedAt) || b.id.localeCompare(a.id),
      )
  }

  async find(ownerId: string, address: string): Promise<AgentRecord | null> {
    for (const record of this.#records.values()) {
      if (record.ownerId === ownerId && record.address === address)
        return record
    }
    return null
  }

  async approve(approval: NewApproval): Promise<AgentRecord> {
    const { id, ownerId, address, scopes, now } = approval
    const name = this.#names.get(address)
    if (name === undefined) throw new Error('That agent is not known.')
    const held = await this.find(ownerId, address)
    const record: AgentRecord =
      held === null
        ? {
            id,
            ownerId,
            name,
            address,
            scopes,
            approvedAt: now,
            lastUsedAt: null,
          }
        : { ...held, scopes }
    this.#records.set(record.id, record)
    return record
  }

  async markUsed(id: string, usedAt: string): Promise<void> {
    const record = this.#records.get(id)
    if (record === undefined) return
    this.#records.set(id, { ...record, lastUsedAt: usedAt })
  }

  async remove(ownerId: string, id: string): Promise<AgentRecord | null> {
    const record = this.#records.get(id)
    if (record?.ownerId !== ownerId) return null
    this.#records.delete(id)
    return record
  }

  async sweep(): Promise<number> {
    return 0
  }
}
