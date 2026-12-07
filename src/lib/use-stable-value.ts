import { useRef } from 'react'

/** `value`, or the one given before while it is equal as JSON, so a hook or memo that depends on it runs only when it really changes. For plain data. */
export function useStableValue<T>(value: T): T {
  const kept = useRef<{ key: string; value: T } | undefined>(undefined)
  const key = JSON.stringify(value)
  if (kept.current?.key !== key) kept.current = { key, value }
  return kept.current.value
}
