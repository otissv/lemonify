import { z } from 'zod'

/** A document or a workflow, by the name it has now. */
export const namedItemSchema = z.object({
  kind: z.enum(['document', 'workflow']),
  id: z.string(),
  name: z.string(),
})

export type NamedItem = z.infer<typeof namedItemSchema>

export function isSameItem(
  a: Pick<NamedItem, 'kind' | 'id'>,
  b: Pick<NamedItem, 'kind' | 'id'>,
): boolean {
  return a.kind === b.kind && a.id === b.id
}

/** `names`, and those of `others` it does not have. */
export function withNames(
  names: ReadonlyArray<NamedItem>,
  others: ReadonlyArray<NamedItem>,
): ReadonlyArray<NamedItem> {
  const missing = others.filter(
    (other) => !names.some((name) => isSameItem(name, other)),
  )
  return missing.length === 0 ? names : [...names, ...missing]
}
