import { useCallback, useMemo } from 'react'

import type { LutSummary } from '@/features/luts/lut.schema'
import { ALL_SUBCATEGORIES, OWN_LUTS } from '@/features/luts/standard-catalogue'
import type { LutCategory } from '@/features/luts/standard-catalogue'
import { OptionSelect } from '@/features/tools/blend-controls'

export { OWN_LUTS }

/** What a list of LUTs shows: the User's own, or a category of the standard ones, narrowed to a subcategory or not. */
export type LutView = { collection: string; subcategory?: string }

export const OWN_VIEW: LutView = { collection: OWN_LUTS }

/** What the User's own LUTs are called wherever a list offers them. */
export const OWN_LUTS_LABEL = 'My LUTs'

export function lutsIn(
  { collection, subcategory }: LutView,
  own: ReadonlyArray<LutSummary>,
  standard: ReadonlyArray<LutSummary>,
): ReadonlyArray<LutSummary> {
  if (collection === OWN_LUTS) return own
  return standard.filter(
    (lut) =>
      lut.category === collection &&
      (subcategory === undefined || lut.subcategory === subcategory),
  )
}

interface LutViewProps {
  categories: ReadonlyArray<LutCategory>
  value: LutView
  onChange: (view: LutView) => void
}

/** Chooses which LUTs a list shows. */
export function LutCollectionSelect({
  categories,
  value,
  onChange,
}: LutViewProps): React.JSX.Element {
  const labels = useMemo(() => {
    const found: Record<string, string> = { [OWN_LUTS]: OWN_LUTS_LABEL }
    for (const { id, label } of categories) found[id] = label
    return found
  }, [categories])
  const handleChange = useCallback(
    (collection: string) => onChange({ collection }),
    [onChange],
  )
  return (
    <OptionSelect
      label="Collection"
      value={value.collection}
      labels={labels}
      options={Object.keys(labels)}
      onChange={handleChange}
    />
  )
}

/** Narrows a category to one of its subcategories; nothing for the User's own LUTs. */
export function LutSubcategorySelect({
  categories,
  value,
  onChange,
}: LutViewProps): React.JSX.Element | null {
  const { collection, subcategory } = value
  const category = categories.find(({ id }) => id === collection)
  const handleChange = useCallback(
    (next: string) =>
      onChange({
        collection,
        subcategory: next === ALL_SUBCATEGORIES ? undefined : next,
      }),
    [onChange, collection],
  )
  if (category === undefined) return null
  const labels: Record<string, string> = { [ALL_SUBCATEGORIES]: 'All' }
  for (const { id, label } of category.subcategories) labels[id] = label
  return (
    <OptionSelect
      label="Subcategory"
      value={subcategory ?? ALL_SUBCATEGORIES}
      labels={labels}
      options={Object.keys(labels)}
      onChange={handleChange}
    />
  )
}
