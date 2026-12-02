import { useEffect, useState } from 'react'

const ONE_TO_ONE = 1

function currentRatio(): number {
  const ratio = window.devicePixelRatio
  return Number.isFinite(ratio) && ratio > 0 ? ratio : ONE_TO_ONE
}

/**
 * The screen's device pixels per CSS pixel, which 100% counts in (decision
 * 28 of the browser preview to-do). It changes when the window moves to
 * another screen or the browser is zoomed, which a media query on the
 * present ratio tells.
 */
export function usePixelRatio(): number {
  const [ratio, setRatio] = useState(currentRatio)

  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${ratio}dppx)`)
    const handleChange = (): void => {
      setRatio(currentRatio())
    }
    query.addEventListener('change', handleChange)
    return () => {
      query.removeEventListener('change', handleChange)
    }
  }, [ratio])

  return ratio
}
