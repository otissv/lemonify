import { useId } from 'react'

import type { StepBlend } from '@/features/pipeline/step-blend'
import { useStepDraft } from '@/features/pipeline/use-step-draft'
import { BlendModeSelect, OpacitySlider } from '@/features/tools/blend-controls'

interface BlendSectionProps {
  blend: StepBlend
  onChange: (blend: StepBlend) => void
}

/** How a step or a layer is blended with the picture below it: the one Blend section every tool shows. */
export function BlendSection({
  blend,
  onChange,
}: BlendSectionProps): React.JSX.Element {
  const headingId = useId()

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 border-t p-4"
    >
      <h3 id={headingId} className="text-title-sm">
        Blend
      </h3>
      <BlendModeSelect
        value={blend.mode}
        onChange={(mode) => {
          onChange({ ...blend, mode })
        }}
      />
      <OpacitySlider
        value={blend.opacity}
        onChange={(opacity) => {
          onChange({ ...blend, opacity })
        }}
      />
    </section>
  )
}

interface StepBlendOptionsProps {
  blend: StepBlend
  onBlendChange: (blend: StepBlend) => void
}

/** A step's Blend section, saving a run of edits as one change. */
export function StepBlendOptions({
  blend,
  onBlendChange,
}: StepBlendOptionsProps): React.JSX.Element {
  const { draft, change, flush } = useStepDraft<StepBlend>(blend, onBlendChange)

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: blur bubbles from the section's fields, so this only saves the pending edit when focus leaves them
    <div onBlur={flush}>
      <BlendSection blend={draft} onChange={change} />
    </div>
  )
}
