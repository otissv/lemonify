import type { SourceSummary } from '@/features/documents/document'
import { MAX_LOOKED_UP_IMAGES } from '@/features/sources/image-requests'
import { lookUpImages } from '@/features/sources/images-client'

type Asked = {
  resolve: (image: SourceSummary | null) => void
  reject: (error: unknown) => void
}

let asked = new Map<string, Asked[]>()

async function answer(
  ids: ReadonlyArray<string>,
  waiting: ReadonlyMap<string, ReadonlyArray<Asked>>,
): Promise<void> {
  try {
    const found = new Map<string, SourceSummary>()
    for (const image of await lookUpImages(ids)) found.set(image.id, image)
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
  for (let start = 0; start < ids.length; start += MAX_LOOKED_UP_IMAGES) {
    void answer(ids.slice(start, start + MAX_LOOKED_UP_IMAGES), waiting)
  }
}

/** An image by its id, or null when there is none. Those asked for at the same moment, such as every input image of a workflow, go in one request. */
export function lookUpImage(id: string): Promise<SourceSummary | null> {
  return new Promise((resolve, reject) => {
    if (asked.size === 0) queueMicrotask(send)
    asked.set(id, [...(asked.get(id) ?? []), { resolve, reject }])
  })
}
