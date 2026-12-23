import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useCallback, useState } from 'react'

import { usePlaceInList } from '@/features/create-from/use-item-choices'
import { ListPager } from '@/features/lists/list-pager'
import { MAX_PAGE_SIZE } from '@/features/lists/list-query'
import { ListSearch } from '@/features/lists/list-search'
import {
  LutCollectionSelect,
  LutSubcategorySelect,
} from '@/features/luts/lut-collection'
import { LutInput } from '@/features/luts/lut-lookup'
import { LUT_GONE } from '@/features/luts/lut-step'
import type { LutStep } from '@/features/luts/lut-step'
import {
  keepSameView,
  lutCategoriesQuery,
  lutQuery,
  lutsQuery,
} from '@/features/luts/luts-queries'
import type { LutView } from '@/features/luts/luts-queries'
import { OWN_LUTS } from '@/features/luts/standard-catalogue'
import type { LutCategory } from '@/features/luts/standard-catalogue'
import { DEFAULT_STEP_BLEND } from '@/features/pipeline/step-blend'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { OptionSelect } from '@/features/tools/blend-controls'
import { StepBlendOptions } from '@/features/tools/blend-section'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The LUTs could not be loaded.'

export const LUT_INPUT_LABELS: Readonly<Record<LutInput, string>> = {
  [LutInput.Srgb]: 'sRGB',
  [LutInput.Linear]: 'Linear',
}

/** The choice that takes the step's LUT away. No LUT has an empty id. */
const NO_LUT = 'none'

interface LutStepOptionsProps {
  step: LutStep
  onLutChange: (lutId: string | null, input: LutInput) => void
  onBlendChange: (blend: StepBlend) => void
}

const NO_CATEGORIES: ReadonlyArray<LutCategory> = []

/** Which LUT the step uses: a collection, a search of it and a page of what it finds. */
function LutPicker({
  step: { lutId, input },
  onLutChange,
}: Omit<LutStepOptionsProps, 'onBlendChange'>): React.JSX.Element {
  const { data: categories = NO_CATEGORIES } = useQuery(lutCategoriesQuery)
  const { data: chosen } = useQuery({
    ...lutQuery(lutId ?? ''),
    enabled: lutId !== undefined,
  })
  const [browsed, setBrowsed] = useState<LutView>()
  const view = browsed ?? { collection: chosen?.category ?? OWN_LUTS }
  const at = usePlaceInList()
  const page = lutsQuery(view, {
    q: at.search,
    sort: 'name',
    limit: MAX_PAGE_SIZE,
    ...at.place,
  })
  const { data, error } = useQuery({
    ...page,
    placeholderData: keepSameView(page.queryKey),
  })
  const labels: Record<string, string> = { [NO_LUT]: 'None' }
  for (const { id, name } of data?.items ?? []) labels[id] = name
  // The step's LUT stays named while another collection is looked through.
  if (chosen) labels[chosen.id] = chosen.name
  const words = at.search.trim()
  const isEmpty = data?.items.length === 0

  function handleBrowse(next: LutView): void {
    setBrowsed(next)
    at.setSearch('')
  }

  function handleLutChange(next: string): void {
    onLutChange(next === NO_LUT ? null : next, input)
  }

  return (
    <div className="flex flex-col gap-2">
      <LutCollectionSelect
        categories={categories}
        value={view}
        onChange={handleBrowse}
      />
      <LutSubcategorySelect
        categories={categories}
        value={view}
        onChange={handleBrowse}
      />
      <ListSearch
        label="Search LUTs"
        value={at.search}
        onSearch={at.setSearch}
      />
      <OptionSelect
        label="LUT"
        value={lutId ?? NO_LUT}
        labels={labels}
        options={Object.keys(labels)}
        onChange={handleLutChange}
      />
      {data && <ListPager label="Pages of LUTs" page={data} onGoTo={at.goTo} />}
      {isEmpty && words !== '' && (
        <p role="status" className="text-caption text-muted-foreground">
          No LUTs match “{words}”.
        </p>
      )}
      {chosen && chosen.description !== null && (
        <p className="text-caption text-muted-foreground">
          {chosen.description}
        </p>
      )}
      {error !== null && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
      {chosen === null && (
        <p role="status" className="text-caption text-destructive">
          {LUT_GONE}
        </p>
      )}
      {isEmpty && words === '' && view.collection === OWN_LUTS && (
        <Link to="/luts" className="text-caption underline">
          Import one on the LUTs page
        </Link>
      )}
    </div>
  )
}

/** A LUT step's options, in a document and in a workflow alike: which library LUT, the colour space it expects, and how strongly it shows (LUT decisions 5, 6 and 8). */
export function LutStepOptions({
  step,
  onLutChange,
  onBlendChange,
}: LutStepOptionsProps): React.JSX.Element {
  const { lutId, input } = step
  const handleInputChange = useCallback(
    (next: LutInput): void => onLutChange(lutId ?? null, next),
    [onLutChange, lutId],
  )

  return (
    <>
      <div className="flex flex-col gap-4 p-4">
        <LutPicker step={step} onLutChange={onLutChange} />
        <OptionSelect
          label="Input"
          value={input}
          labels={LUT_INPUT_LABELS}
          options={Object.values(LutInput)}
          onChange={handleInputChange}
        />
      </div>
      <StepBlendOptions
        blend={step.blend ?? DEFAULT_STEP_BLEND}
        onBlendChange={onBlendChange}
      />
    </>
  )
}
