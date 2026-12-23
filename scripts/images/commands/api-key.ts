import { z } from 'zod'

import { KeyAccess } from '../../../src/features/api-keys/api-key.ts'
import type { ApiKeyView } from '../../../src/features/api-keys/api-key.ts'
import { defineAppCommand } from '../app-command.ts'

const NEVER = 'never used'

function lineOf({ id, name, access, start, lastUsedAt }: ApiKeyView): string {
  const used = lastUsedAt === null ? NEVER : `last used ${lastUsedAt}`
  return `${id}  ${name}  ${access}  ${start}…  ${used}`
}

export const apiKeyCreateCommand = defineAppCommand({
  name: 'api-key create',
  summary: 'Make a key for an app or script to use the API with',
  synopsis: '<name> [--access read|full]',
  help: `Makes an API key and prints it, this once: only its hash is kept, so it cannot
be shown again. An app sends it as "Authorization: Bearer <key>". The key acts
for you, on the website's address; the commands here need none.

Options:
  --access <what>      read (default): read everything of yours and change
                       nothing. full: all you can do, but for your keys and
                       your account`,
  shape: {
    name: z.string(),
    access: z.enum(KeyAccess).default(KeyAccess.Read),
  },
  positionals: ['name'],
  flags: { access: { type: 'string' } },
  async run({ app, actor, options: { name, access } }) {
    return { key: await app.apiKeys.create(actor, { name, access }) }
  },
  format: ({ key }) =>
    `${key.token}\n\nKeep it now: it cannot be shown again.\n${lineOf(key)}`,
})

export const apiKeyListCommand = defineAppCommand({
  name: 'api-key list',
  summary: 'List your API keys',
  synopsis: '',
  help: `Lists your API keys, newest first: the id, the name, what it may do, how it
starts and when it was last used, to about a minute. The keys themselves cannot
be shown.`,
  shape: {},
  async run({ app, actor }) {
    return { keys: await app.apiKeys.list(actor) }
  },
  format: ({ keys }) =>
    keys.length === 0
      ? 'You have no API keys.'
      : keys.map((key) => lineOf(key)).join('\n'),
})

export const apiKeyCancelCommand = defineAppCommand({
  name: 'api-key cancel',
  summary: 'Cancel an API key',
  synopsis: '<keyId>',
  help: 'Cancels a key. What uses it is refused from then on, and it cannot be brought back. `api-key list` shows the ids.',
  shape: { keyId: z.string().min(1) },
  positionals: ['keyId'],
  async run({ app, actor, options: { keyId } }) {
    await app.apiKeys.cancel(actor, keyId)
    return { cancelled: keyId }
  },
  format: ({ cancelled }) => `Cancelled ${cancelled}.`,
})
