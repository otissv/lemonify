import { useState } from 'react'

import { cn } from '@/lib/utils'

const FILES_TYPE = 'Files'

interface LibraryDropZoneProps {
  /** What the region holds, for assistive technology. */
  label: string
  /** What it says while files are over it. */
  hint: string
  onFiles: (files: ReadonlyArray<File>) => void
  className?: string
  children: React.ReactNode
}

/** A region that takes files dragged from the computer onto it, with a hint while they are over it. The upload button does the same from the keyboard. */
export function LibraryDropZone({
  label,
  hint,
  onFiles,
  className,
  children,
}: LibraryDropZoneProps): React.JSX.Element {
  const [over, setOver] = useState(false)

  function handleDragOver(event: React.DragEvent<HTMLElement>): void {
    if (!event.dataTransfer.types.includes(FILES_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setOver(true)
  }

  function handleDragLeave(event: React.DragEvent<HTMLElement>): void {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    setOver(false)
  }

  function handleDrop(event: React.DragEvent<HTMLElement>): void {
    if (!event.dataTransfer.types.includes(FILES_TYPE)) return
    event.preventDefault()
    setOver(false)
    onFiles([...event.dataTransfer.files])
  }

  return (
    <section
      aria-label={label}
      className={cn('relative', className)}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {children}
      {over && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-background/80 text-title-md"
        >
          {hint}
        </div>
      )}
    </section>
  )
}
