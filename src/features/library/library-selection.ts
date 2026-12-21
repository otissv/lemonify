/** Which images of the library page are selected, and the one a Shift-click selects from. Screen-only: never saved. */
export type LibrarySelection = {
  /** In the order the images were shown when they were selected. */
  ids: ReadonlyArray<string>
  anchor: string | undefined
}

export const NO_SELECTION: LibrarySelection = { ids: [], anchor: undefined }

/** How a click changes the selection: a plain click, Ctrl or Cmd, or Shift. */
export enum SelectMode {
  Only = 'only',
  Toggle = 'toggle',
  Range = 'range',
}

function inShownOrder(
  ids: ReadonlySet<string>,
  shown: ReadonlyArray<string>,
): string[] {
  const ordered: string[] = []
  for (const id of shown) if (ids.has(id)) ordered.push(id)
  return ordered
}

/** The selection after clicking `id`, one of the `shown` images, in `mode`. */
export function selectImage(
  selection: LibrarySelection,
  shown: ReadonlyArray<string>,
  id: string,
  mode: SelectMode,
): LibrarySelection {
  if (mode === SelectMode.Toggle) {
    const ids = new Set(selection.ids)
    if (ids.has(id)) ids.delete(id)
    else ids.add(id)
    return { ids: inShownOrder(ids, shown), anchor: id }
  }
  const from =
    selection.anchor === undefined ? -1 : shown.indexOf(selection.anchor)
  const to = shown.indexOf(id)
  if (mode === SelectMode.Only || from === -1 || to === -1) {
    return { ids: [id], anchor: id }
  }
  const [start, end] = from <= to ? [from, to] : [to, from]
  return { ids: shown.slice(start, end + 1), anchor: selection.anchor }
}

/** Every image shown, as Ctrl+A selects them; Shift then selects a run from the same anchor, or from the first image. */
export function selectAll(
  selection: LibrarySelection,
  shown: ReadonlyArray<string>,
): LibrarySelection {
  if (shown.length === 0) return NO_SELECTION
  const anchor =
    selection.anchor !== undefined && shown.includes(selection.anchor)
      ? selection.anchor
      : shown[0]
  return { ids: [...shown], anchor }
}

/** The selection without the images that are not in `existing` (deleted, or hidden by a search); the same object when none went. */
export function keepExisting(
  selection: LibrarySelection,
  existing: ReadonlyArray<string>,
): LibrarySelection {
  const present = new Set(existing)
  const ids = selection.ids.filter((id) => present.has(id))
  if (ids.length === selection.ids.length) return selection
  const anchor =
    selection.anchor !== undefined && present.has(selection.anchor)
      ? selection.anchor
      : undefined
  return { ids, anchor }
}

/** The selection, or the first image shown when nothing is selected, for a page that always has one selected. */
export function atLeastOne(
  selection: LibrarySelection,
  shown: ReadonlyArray<string>,
): LibrarySelection {
  const [first] = shown
  if (selection.ids.length > 0 || first === undefined) return selection
  return { ids: [first], anchor: first }
}

/** The selection narrowed to the image last chosen, for Escape on a page that always has one selected. */
export function onlyAnchor(selection: LibrarySelection): LibrarySelection {
  const { anchor } = selection
  return anchor === undefined ? NO_SELECTION : { ids: [anchor], anchor }
}
