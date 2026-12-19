import { LUT_CATEGORY_LABELS, LutCategory } from '@/features/luts/standard-lut'
import type { LutSummary } from '@/features/luts/lut.schema'
import { OptionSelect } from '@/features/tools/blend-controls'

/** The User's own LUTs, or one category of the standard ones. */
export type LutCollection = 'own' | LutCategory

export const OWN_LUTS = 'own' satisfies LutCollection

const LABELS: Readonly<Record<LutCollection, string>> = {
  [OWN_LUTS]: 'Your LUTs',
  ...LUT_CATEGORY_LABELS,
}

const COLLECTIONS: ReadonlyArray<LutCollection> = [
  OWN_LUTS,
  ...Object.values(LutCategory),
]

export function lutsIn(
  collection: LutCollection,
  own: ReadonlyArray<LutSummary>,
  standard: ReadonlyArray<LutSummary>,
): ReadonlyArray<LutSummary> {
  if (collection === OWN_LUTS) return own
  return standard.filter(({ category }) => category === collection)
}

interface LutCollectionSelectProps {
  value: LutCollection
  onChange: (collection: LutCollection) => void
}

/** Chooses which LUTs a list shows. */
export function LutCollectionSelect({
  value,
  onChange,
}: LutCollectionSelectProps): React.JSX.Element {
  return (
    <OptionSelect
      label="Collection"
      value={value}
      labels={LABELS}
      options={COLLECTIONS}
      onChange={onChange}
    />
  )
}
