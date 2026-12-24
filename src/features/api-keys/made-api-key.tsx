import { ShownOnce } from '@/components/ui/shown-once'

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
    <ShownOnce
      title="Your new key"
      label={`The key ${name}`}
      value={token}
      onDone={onDone}
    />
  )
}
