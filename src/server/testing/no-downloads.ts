const LOCAL_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
])
const WEB_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:'])

function addressOf(input: RequestInfo | URL): URL | undefined {
  const address = input instanceof Request ? input.url : String(input)
  return URL.canParse(address) ? new URL(address) : undefined
}

const send = globalThis.fetch

/**
 * Refuses every request that leaves this machine, so a test that would
 * download a model fails at once and says so, instead of waiting for it on
 * the first run and passing on the next. The tests that need the real models
 * are named `*.model.test.ts` and run with `pnpm test:models`.
 */
globalThis.fetch = async (input, init) => {
  const url = addressOf(input)
  if (
    url !== undefined &&
    WEB_PROTOCOLS.has(url.protocol) &&
    !LOCAL_HOSTS.has(url.hostname)
  ) {
    throw new Error(
      `A test tried to download ${url.href}. Use a stand-in, or name the test *.model.test.ts.`,
    )
  }
  return send(input, init)
}

export {}
