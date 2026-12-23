import { ChoiceField } from '@/features/create-from/choice-field'
import type { ItemChoices } from '@/features/create-from/use-item-choices'
import { ListPager } from '@/features/lists/list-pager'
import { ListSearch } from '@/features/lists/list-search'

interface ItemChooserProps {
  /** What one is called, as in "Workflow". */
  label: string
  /** What they are called together, as in "workflows". */
  plural: string
  items: ItemChoices
  disabled?: boolean
}

/** Chooses one item of a list that is read a page at a time: a search, the page's items and its neighbours. */
export function ItemChooser({
  label,
  plural,
  items,
  disabled = false,
}: ItemChooserProps): React.JSX.Element {
  return (
    <>
      <ListSearch
        label={`Search ${plural}`}
        value={items.search}
        onSearch={items.setSearch}
      />
      <ChoiceField
        label={label}
        value={items.chosen?.value ?? ''}
        choices={items.choices}
        disabled={disabled || items.loading}
        onChange={items.choose}
      />
      <ListPager
        label={`Pages of ${plural}`}
        page={items.page}
        onGoTo={items.goTo}
      />
    </>
  )
}
