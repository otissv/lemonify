import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Refinement } from '@/features/painting/selection'

type RefinementName = keyof Refinement

interface RefineFieldSpec {
  name: RefinementName
  label: string
  step: number
}

/** Select and Mask's Global Refinements, in the order they are worked. */
const FIELDS: ReadonlyArray<RefineFieldSpec> = [
  { name: 'smooth', label: 'Smooth (px)', step: 0.5 },
  { name: 'feather', label: 'Feather (px)', step: 0.1 },
  { name: 'contrast', label: 'Contrast (%)', step: 1 },
  { name: 'shiftEdge', label: 'Shift edge (%)', step: 1 },
]

type Typed = Readonly<Partial<Record<RefinementName, string>>>

/** The refinement the fields give: each filled-in field, by its number. */
function refinementOf(typed: Typed): Refinement {
  const refinement: Refinement = {}
  for (const { name } of FIELDS) {
    const text = typed[name]?.trim()
    if (text === undefined || text === '') continue
    refinement[name] = Number(text)
  }
  return refinement
}

interface RefineFieldProps extends RefineFieldSpec {
  value: string
  onType: (name: RefinementName, text: string) => void
}

function RefineField({
  name,
  label,
  step,
  value,
  onType,
}: RefineFieldProps): React.JSX.Element {
  const id = useId()
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>): void => {
      onType(name, event.target.value)
    },
    [name, onType],
  )
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        value={value}
        onChange={handleChange}
      />
    </div>
  )
}

interface RefineEdgeFormProps {
  /** Makes the refinement, answering why it was refused, or '' once it is made. */
  onApply: (refinement: Refinement) => string
}

/**
 * Select and Mask's refinements of an edge (masks decision 13): smooth,
 * feather, contrast and shift edge, each applied only when filled in, in that
 * order. The same for a selection and a mask; what is refined is the caller's.
 */
export function RefineEdgeForm({
  onApply,
}: RefineEdgeFormProps): React.JSX.Element {
  const [typed, setTyped] = useState<Typed>({})
  const [problem, setProblem] = useState('')
  const refinement = refinementOf(typed)
  const empty = Object.keys(refinement).length === 0

  const handleType = useCallback((name: RefinementName, text: string): void => {
    setTyped((current) => ({ ...current, [name]: text }))
  }, [])

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      event.preventDefault()
      const refused = onApply(refinementOf(typed))
      setProblem(refused)
      if (refused === '') setTyped({})
    },
    [onApply, typed],
  )

  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
      <div className="grid grid-cols-2 gap-2">
        {FIELDS.map((field) => (
          <RefineField
            key={field.name}
            {...field}
            value={typed[field.name] ?? ''}
            onType={handleType}
          />
        ))}
      </div>
      {problem === '' ? null : (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
      <Button type="submit" disabled={empty}>
        Refine edge
      </Button>
    </form>
  )
}
