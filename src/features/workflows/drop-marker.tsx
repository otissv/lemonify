import { cn } from '@/lib/utils'

type MarkerRect = { x: number; y: number; width: number; height: number }

interface DropMarkerProps {
  /** Where the marker is drawn, in the diagram's own coordinates. */
  rect: MarkerRect
  /** Why the place cannot take what is dragged; undefined when it can. */
  refusal?: string
}

/** Shows, while something is dragged, where it will go, or that it cannot go there and why. It knows nothing of what is dragged. */
export function DropMarker({
  rect,
  refusal,
}: DropMarkerProps): React.JSX.Element {
  const refused = refusal !== undefined
  return (
    <div
      data-slot="drop-marker"
      data-state={refused ? 'refused' : 'allowed'}
      className="pointer-events-none absolute top-0 left-0"
      style={{
        transform: `translate(${rect.x}px, ${rect.y}px)`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      }}
    >
      <div
        aria-hidden="true"
        className={cn(
          'size-full rounded-sm',
          refused
            ? 'border-2 border-dashed border-destructive bg-destructive/20'
            : 'border-2 border-ring bg-ring/30',
        )}
      />
      {refused && (
        <p
          role="status"
          className="absolute top-full left-1/2 mt-2 w-56 -translate-x-1/2 rounded-md bg-popover px-2 py-1 text-center text-caption text-popover-foreground shadow-md"
        >
          {refusal}
        </p>
      )}
    </div>
  )
}
