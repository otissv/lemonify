import { createContext, useContext, useId } from 'react'

const RadioNameContext = createContext<string | undefined>(undefined)

interface RadioFieldProps {
  legend: string
  disabled: boolean
  children: React.ReactNode
}

/** A set of radio options under one legend; the options inside it share its name. */
export function RadioField({
  legend,
  disabled,
  children,
}: RadioFieldProps): React.JSX.Element {
  const name = useId()
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-1 text-body-md font-medium">{legend}</legend>
      <RadioNameContext.Provider value={name}>
        {children}
      </RadioNameContext.Provider>
    </fieldset>
  )
}

interface RadioOptionProps {
  value: string
  label: string
  hint?: string
  checked: boolean
  onSelect: (value: string) => void
}

/** One option of a `RadioField`, with a line saying what it does. */
export function RadioOption({
  value,
  label,
  hint,
  checked,
  onSelect,
}: RadioOptionProps): React.JSX.Element {
  const name = useContext(RadioNameContext)
  if (name === undefined) {
    throw new TypeError('A RadioOption goes inside a RadioField.')
  }

  function handleChange(): void {
    onSelect(value)
  }

  return (
    <label className="flex items-start gap-2">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={handleChange}
        className="mt-1 accent-primary"
      />
      <span className="flex flex-col">
        <span className="text-body-md">{label}</span>
        {hint !== undefined && (
          <span className="text-body-sm text-muted-foreground">{hint}</span>
        )}
      </span>
    </label>
  )
}
