import { RiCornerLeftDownLine } from '@remixicon/react'

interface ClippedRowProps {
  /** The name of the clipped step. */
  label: string
  children: React.ReactNode
}

/** A row of a step clipped to the step below it (masks decision 14): marked with an arrow down to that step, as a layer panel marks a clipping mask. */
export function ClippedRow({
  label,
  children,
}: ClippedRowProps): React.JSX.Element {
  return (
    <div className="flex items-start gap-1">
      <span
        role="img"
        aria-label={`${label} is clipped to the step below`}
        title="Clipped to the step below"
        className="mt-2 text-muted-foreground"
      >
        <RiCornerLeftDownLine aria-hidden="true" className="size-4" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
