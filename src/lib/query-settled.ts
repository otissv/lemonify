import type { MutationKey, QueryClient } from '@tanstack/react-query'

/** Resolves when no change of this kind is being sent, so what is read after it does not bring back what was there before. */
export function changesSettled(
  client: QueryClient,
  mutationKey: MutationKey,
): Promise<void> {
  const isSending = (): boolean => client.isMutating({ mutationKey }) > 0
  if (!isSending()) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = client.getMutationCache().subscribe(() => {
      if (isSending()) return
      stop()
      resolve()
    })
  })
}
