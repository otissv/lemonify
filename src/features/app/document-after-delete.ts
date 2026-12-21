/**
 * The document to show after deleting one: the next in the list, or the one
 * before when it was last, or the first when it has already left the list;
 * undefined when none is left.
 */
export function documentAfterDelete(
  documents: ReadonlyArray<{ id: string }>,
  deletedId: string,
): string | undefined {
  const index = documents.findIndex(({ id }) => id === deletedId)
  if (index === -1) return documents[0]?.id
  return (documents[index + 1] ?? documents[index - 1])?.id
}
