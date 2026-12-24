import type { KeyAccess } from '@/features/api-keys/api-key'

export type ApiKeyRecord = {
  id: string
  ownerId: string
  name: string
  access: KeyAccess
  /** What is known of the key itself: it cannot be worked out from this. */
  tokenHash: string
  /** How the key starts, so its owner can tell which it is. */
  start: string
  createdAt: string
  lastUsedAt: string | null
}

/** Where the API keys each User made are kept. */
export interface ApiKeyDao {
  /** Stores the key, unless its owner has `most` already; of several at once, no more than that are stored. Returns whether it was. */
  insert(record: ApiKeyRecord, most: number): Promise<boolean>
  /** The owner's keys, newest first. */
  listByOwner(ownerId: string): Promise<ApiKeyRecord[]>
  findByHash(tokenHash: string): Promise<ApiKeyRecord | null>
  /** Says the key was used at `usedAt`. */
  markUsed(id: string, usedAt: string): Promise<void>
  /** Returns the key that went, or null when the owner had no such key. */
  delete(ownerId: string, id: string): Promise<ApiKeyRecord | null>
}
