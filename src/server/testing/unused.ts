/** Stands in for something a test gives but must never reach, but for the `given` parts: any other use of it fails, saying what it was. */
export function unused<T extends object>(
  name: string,
  given: Partial<T> = {},
): T {
  return new Proxy(given as T, {
    get(target, property, receiver) {
      if (property in target) return Reflect.get(target, property, receiver)
      throw new Error(
        `${name}.${String(property)} was not expected to be used.`,
      )
    },
  })
}
