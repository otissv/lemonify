/**
 * Loaded by every process the tests start (`NODE_OPTIONS` in
 * `vitest.config.ts`): a worker or CLI command started by a test gets the
 * same stand-in models and the same refusal to download as the test itself.
 */
import { registerHooks } from 'node:module'

import '../../src/server/testing/no-downloads.ts'

const REAL_MODELS = new URL(
  '../../src/server/ai/picture-models.ts',
  import.meta.url,
).href
const STAND_IN_MODELS = new URL(
  '../../src/server/testing/stand-in-picture-models.ts',
  import.meta.url,
).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context)
    if (resolved.url !== REAL_MODELS) return resolved
    return { ...resolved, url: STAND_IN_MODELS }
  },
})
