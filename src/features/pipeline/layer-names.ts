import type { LayerNames } from '@/features/pipeline/layer-kind-types'
import type { NamedItem } from '@/features/pipeline/named-item'

/** What the layers of a pipeline use, by name: documents and workflows, and images. */
export interface NamedItems {
  used: ReadonlyArray<NamedItem>
  sources: ReadonlyArray<{ id: string; fileName: string }>
}

function lookupOf<Item extends { id: string }>(
  items: ReadonlyArray<Item>,
  name: (item: Item) => string,
): (id: string) => string | undefined {
  const byId = new Map<string, string>()
  for (const item of items) byId.set(item.id, name(item))
  return (id) => byId.get(id)
}

/** The names layer rows show for the images, documents and workflows their layers use. */
export function layerNames({ used, sources }: NamedItems): LayerNames {
  const named = (kind: NamedItem['kind']) =>
    lookupOf(
      used.filter((item) => item.kind === kind),
      (item) => item.name,
    )
  return {
    image: lookupOf(sources, (source) => source.fileName),
    document: named('document'),
    workflow: named('workflow'),
  }
}
