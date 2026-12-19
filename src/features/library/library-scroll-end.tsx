import { useEffect, useRef } from 'react'

interface LibraryScrollEndProps {
  /** Called when the end of the list comes into view; a new function watches again, so a short page asks for the next. */
  onReach: () => void
  /** What is being read, for assistive technology. */
  children: React.ReactNode
}

/** The end of a list that grows as it is scrolled to. */
export function LibraryScrollEnd({
  onReach,
  children,
}: LibraryScrollEndProps): React.JSX.Element {
  const end = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const element = end.current
    if (element === null) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) onReach()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [onReach])
  return (
    <p ref={end} role="status" className="text-caption text-muted-foreground">
      {children}
    </p>
  )
}
