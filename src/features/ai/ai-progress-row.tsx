import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { PERCENT } from '@/lib/numbers'

interface AiProgressRowProps {
  /** What the tool is doing, such as downloading its model. */
  label: string
  /** How far, from 0 to 1. */
  fraction: number
  onCancel: () => void
}

/** How far an AI tool has got, with a button that stops it. */
export function AiProgressRow({
  label,
  fraction,
  onCancel,
}: AiProgressRowProps): React.JSX.Element {
  const percent = Math.round(fraction * PERCENT)
  return (
    <div className="flex flex-col gap-1.5">
      <p role="status" className="text-caption text-muted-foreground">
        {label}… {percent}%
      </p>
      <div className="flex items-center gap-3">
        <Progress
          value={percent}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={PERCENT}
          aria-valuenow={percent}
          className="h-1.5 flex-1"
        />
        <Button variant="secondary" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
