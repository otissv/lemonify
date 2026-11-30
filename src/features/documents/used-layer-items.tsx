import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { convertLayer } from '@/features/create-from/convert-layer'
import type { LayerNames, UsedItem } from '@/features/pipeline/layer-kinds'
import { useOpenUsedItem } from '@/features/tools/used-item'

interface UsedLayerItemsProps {
  /** The open document or workflow the layer is in. */
  itemId: string
  stepId: string
  /** What the layer uses. */
  item: UsedItem
  names: LayerNames
}

function usedName(item: UsedItem, names: LayerNames): string | undefined {
  return item.kind === 'document'
    ? names.document(item.documentId)
    : names.workflow(item.workflowId)
}

interface OpenItemProps {
  item: UsedItem
  name: string
}

function OpenItem({ item, name }: OpenItemProps): React.JSX.Element {
  const handleOpen = useOpenUsedItem(item)
  return <DropdownMenuItem onSelect={handleOpen}>Open {name}</DropdownMenuItem>
}

/** What a document layer's or workflow layer's ⋯ menu offers: open what it uses, or make it an embedded copy. */
export function UsedLayerItems({
  itemId,
  stepId,
  item,
  names,
}: UsedLayerItemsProps): React.JSX.Element {
  const name = usedName(item, names)

  function handleConvert(): void {
    void convertLayer(itemId, stepId)
  }

  return (
    <>
      {name !== undefined && <OpenItem item={item} name={name} />}
      <DropdownMenuItem onSelect={handleConvert}>
        Convert to embedded document layer
      </DropdownMenuItem>
    </>
  )
}
