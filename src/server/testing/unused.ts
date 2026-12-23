/** Stands in for something a test gives but must never reach: any use of it fails, saying what it was. */
export function unused<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get(_target, property) {
      throw new Error(
        `${name}.${String(property)} was not expected to be used.`,
      )
    },
  })
}
