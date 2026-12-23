import { z } from 'zod'

/** What a key may do for the person who made it. */
export const KeyAccess = {
  /** Read everything that is theirs, and change nothing. */
  Read: 'read',
  /** Everything they can do themselves, but for their keys and their account. */
  Full: 'full',
} as const

export type KeyAccess = (typeof KeyAccess)[keyof typeof KeyAccess]

export const MAX_KEY_NAME_LENGTH = 100

const keyAccessSchema = z.enum(KeyAccess)

/** A key as its owner sees it in a list: what it may do, never the key itself. */
export const apiKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  access: keyAccessSchema,
  /** How the key starts, to tell which it is. */
  start: z.string(),
  createdAt: z.iso.datetime(),
  /** To about a minute; null while it has never been used. */
  lastUsedAt: z.iso.datetime().nullable(),
})

export type ApiKeyView = z.infer<typeof apiKeySchema>

/** A key that was just made. The key itself is given this once and cannot be read again. */
export const madeApiKeySchema = apiKeySchema.extend({ token: z.string() })

export type MadeApiKey = z.infer<typeof madeApiKeySchema>

export const newApiKeySchema = z.object({
  name: z
    .string('Give the key a name.')
    .trim()
    .min(1, 'Give the key a name.')
    .max(
      MAX_KEY_NAME_LENGTH,
      `A key’s name has at most ${MAX_KEY_NAME_LENGTH} characters.`,
    ),
  access: z.enum(KeyAccess, 'Choose what the key may do: read or full.'),
})

export type NewApiKey = z.input<typeof newApiKeySchema>
