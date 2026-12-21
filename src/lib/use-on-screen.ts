import { useEffect, useState } from 'react'

/** How far beyond the screen an element counts as on it, so a picture is ready before it is scrolled to. */
const MARGIN = '200px'

/** Whether the element is on the screen, or just off it. */
export function useOnScreen(element: React.RefObject<Element | null>): boolean {
  const [onScreen, setOnScreen] = useState(false)
  useEffect(() => {
    const watched = element.current
    if (watched === null) return
    const observer = new IntersectionObserver(
      (entries) => setOnScreen(entries.at(-1)?.isIntersecting ?? false),
      { rootMargin: MARGIN },
    )
    observer.observe(watched)
    return () => observer.disconnect()
  }, [element])
  return onScreen
}
