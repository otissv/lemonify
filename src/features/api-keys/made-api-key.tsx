import { Button } from '@/components/ui/button'
import { CopyField } from '@/components/ui/copy-field'

interface MadeApiKeyPanelProps {
  name: string
  token: string
  onDone: () => void
}

/** The key that was just made, the one time it can be seen. */
export function MadeApiKeyPanel({
  name,
  token,
  onDone,
}: MadeApiKeyPanelProps): React.JSX.Element {
  return (
    <section
      aria-label="Your new key"
      className="flex flex-col gap-3 rounded-md border p-3"
    >
      <CopyField label={`The key ${name}`} value={token} autoFocus />
      <p className="text-caption">
        Copy it now and keep it somewhere safe. It cannot be shown again.
      </p>
      <Button type="button" size="sm" className="self-end" onClick={onDone}>
        Done
      </Button>
    </section>
  )
}
