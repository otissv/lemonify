import { Link } from '@tanstack/react-router'
import { useCallback, useEffect, useState } from 'react'

import {
  LutCollectionSelect,
  LutSubcategorySelect,
  OWN_LUTS,
  lutsIn,
} from '@/features/luts/lut-collection'
import type { LutView } from '@/features/luts/lut-collection'
import { LutInput } from '@/features/luts/lut-lookup'
import { LUT_GONE } from '@/features/luts/lut-step'
import type { LutStep } from '@/features/luts/lut-step'
import { DEFAULT_STEP_BLEND } from '@/features/pipeline/step-blend'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { useStepDraft } from '@/features/pipeline/use-step-draft'
import { OptionSelect } from '@/features/tools/blend-controls'
import { StepBlendForm } from '@/features/tools/step-blend-form'
import { LutsStatus, useLutStore } from '@/store/lut-store'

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

function LutPicker({
  step,
  onLutChange,
}: Omit<LutStepOptionsProps, 'onBlendChange'>): React.JSX.Element {
  const own = useLutStore((state) => state.luts)
  const standard = useLutStore((state) => state.standard)
  const status = useLutStore((state) => state.status)
  const error = useLutStore((state) => state.error)
  const categories = useLutStore((state) => state.categories)
  const load = useLutStore((state) => state.load)
  const loadStandard = useLutStore((state) => state.loadStandard)
  const loadCategories = useLutStore((state) => state.loadCategories)
  useEffect(() => {
    void load()
    void loadStandard()
    void loadCategories()
  }, [load, loadStandard, loadCategories])

  const { lutId, input } = step
  const [browsed, setBrowsed] = useState<LutView>()
  const chosen =
    own.find(({ id }) => id === lutId) ??
    standard.find(({ id }) => id === lutId)
  const view = browsed ?? { collection: chosen?.category ?? OWN_LUTS }
  const labels: Record<string, string> = { [NO_LUT]: 'None' }
  for (const { id, name } of lutsIn(view, own, standard)) {
    labels[id] = name
  }
  // The step's LUT stays named while another collection is looked through.
  if (chosen !== undefined) labels[chosen.id] = chosen.name
  const gone =
    status === LutsStatus.Ready &&
    standard.length > 0 &&
    lutId !== undefined &&
    chosen === undefined
  const handleLutChange = useCallback(
    (next: string): void => onLutChange(next === NO_LUT ? null : next, input),
    [onLutChange, input],
  )

  return (
    <div className="flex flex-col gap-2">
      <LutCollectionSelect
        categories={categories}
        value={view}
        onChange={setBrowsed}
      />
      <LutSubcategorySelect
        categories={categories}
        value={view}
        onChange={setBrowsed}
      />
      <OptionSelect
        label="LUT"
        value={lutId ?? NO_LUT}
        labels={labels}
        options={Object.keys(labels)}
        onChange={handleLutChange}
      />
      {chosen !== undefined && chosen.description !== null && (
        <p className="text-caption text-muted-foreground">
          {chosen.description}
        </p>
      )}
      {error !== null && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
      {gone && (
        <p role="status" className="text-caption text-destructive">
          {LUT_GONE}
        </p>
      )}
      {status === LutsStatus.Ready &&
        view.collection === OWN_LUTS &&
        own.length === 0 && (
          <Link
            to="/library"
            search={{ tab: 'luts' }}
            className="text-caption underline"
          >
            Import one in the library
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
  const { draft, change, flush } = useStepDraft<StepBlend>(
    step.blend ?? DEFAULT_STEP_BLEND,
    onBlendChange,
  )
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
      {/* biome-ignore lint/a11y/noStaticElementInteractions: blur bubbles from the form's fields, so this only saves the pending edit when focus leaves them */}
      <div onBlur={flush}>
        <StepBlendForm
          opacityLabel="Strength"
          blend={draft}
          onChange={change}
        />
      </div>
    </>
  )
}
