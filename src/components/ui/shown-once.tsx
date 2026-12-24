import { Button } from '@/components/ui/button'
import { CopyField } from '@/components/ui/copy-field'

interface ShownOnceProps {
  /** Names the panel, as in "Your new key". */
  title: string
  /** Names what is copied. */
  label: string
  value: string
  onDone: () => void
}

/** Something secret that was just made, the one time it can be seen. */
export function ShownOnce({
  title,
  label,
  value,
  onDone,
}: ShownOnceProps): React.JSX.Element {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-md border p-3"
    >
      <CopyField label={label} value={value} autoFocus />
      <p className="text-caption">
        Copy it now and keep it somewhere safe. It cannot be shown again.
      </p>
      <Button type="button" size="sm" className="self-end" onClick={onDone}>
        Done
      </Button>
    </section>
  )
}
