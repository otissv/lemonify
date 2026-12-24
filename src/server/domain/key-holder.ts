import type { KeyAccess } from '@/features/api-keys/api-key'

import type { Actor } from './actor.ts'

/** Who an API key acts for, and what it may do for them. */
export type KeyHolder = {
  actor: Actor
  keyId: string
  /** What its person called the key. */
  name: string
  access: KeyAccess
}

/** Finds who holds a key. */
export interface KeyReader {
  /** Null for a key that was never made, or was cancelled. */
  holderOf(token: string): Promise<KeyHolder | null>
}
