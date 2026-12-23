import { MAX_LOOKED_UP } from '@/features/lists/selection'

type Asked<T> = {
  resolve: (item: T | null) => void
  reject: (error: unknown) => void
}

/**
 * Looks items up by id, null for one there is not. Those asked for at the same
 * moment, such as every input image of a workflow, go in one request.
 */
export function createLookUp<T extends { id: string }>(
  read: (ids: ReadonlyArray<string>) => Promise<T[]>,
): (id: string) => Promise<T | null> {
  let asked = new Map<string, Asked<T>[]>()

  async function answer(
    ids: ReadonlyArray<string>,
    waiting: ReadonlyMap<string, ReadonlyArray<Asked<T>>>,
  ): Promise<void> {
    try {
      const found = new Map<string, T>()
      for (const item of await read(ids)) found.set(item.id, item)
      for (const id of ids) {
        for (const { resolve } of waiting.get(id) ?? []) {
          resolve(found.get(id) ?? null)
        }
      }
    } catch (error) {
      for (const id of ids) {
        for (const { reject } of waiting.get(id) ?? []) reject(error)
      }
    }
  }

  function send(): void {
    const waiting = asked
    asked = new Map()
    const ids = [...waiting.keys()]
    for (let start = 0; start < ids.length; start += MAX_LOOKED_UP) {
      void answer(ids.slice(start, start + MAX_LOOKED_UP), waiting)
    }
  }

  return (id) =>
    new Promise((resolve, reject) => {
      if (asked.size === 0) queueMicrotask(send)
      asked.set(id, [...(asked.get(id) ?? []), { resolve, reject }])
    })
}
