# UI state persistence to-do

A list of what needs doing, in build order, not a plan. Some state that affects the user experience is held only in a component's `useState` and is lost on a remount, a reload or a new visit. Two layout fields in [`useUiStore`](../src/store/ui-store.ts) are held but not saved. This moves the preferences into `useUiStore` and saves them through `StoredPreferences` (localStorage, `lemonify-preferences`), and puts the library page's search in the URL. Everything here is about the screen, so it is `screenOnly` and needs no CLI command. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section.

Search boxes, text drafts, busy flags, notices, dialog fields and auth fields stay in their components.

## Decisions

Proposed on 2026-12-07; all decided on 2026-12-07; decision 4 answered again the same day.

| #   | Decision                                | Status                             | Proposal                                                                                                                                                                                          |
| --- | --------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Save the library `sort`?                | Decided: save it                   | Move it from `library-page.tsx` to `useUiStore` and add it to `StoredPreferences`. It is in the URL as well (decision 20 of the [API design](api-design.md)).                                     |
| 2   | Put the library `query` in the URL?     | Decided: put it in the URL         | Keep it in the `/library` search params, so back, forward and reload restore it and the view can be linked. It is saved in localStorage as well (decision 20 of the [API design](api-design.md)). |
| 3   | Put the library `selection` in the URL? | Decided: do not keep it            | The selection stays in the component and is not saved, as library page decision 4 says.                                                                                                           |
| 4   | Save the output panel `mode`?           | Decided 2026-12-07: do not save it | The Size select (Keep size or Responsive widths) keeps following the workflow's saved `widths`; nothing is saved.                                                                                 |
| 5   | Save the aspect-ratio `locked`?         | Decided: one shared saved setting  | Move it from `use-kept-proportion.ts` to `useUiStore` and add it to `StoredPreferences`; every form with the lock shares it.                                                                      |
| 6   | Save `panelCollapsed`?                  | Decided: save it                   | Add it to `StoredPreferences`.                                                                                                                                                                    |
| 7   | Save `workflowSidePanelShare`?          | Decided: save it                   | Add it to `StoredPreferences`, clamped when read back, as `sidebarWidth` is.                                                                                                                      |

## 1. Saved preferences

- [x] Tests first: each of `sort` (decision 1), `locked` (decision 5), `panelCollapsed` (decision 6) and `workflowSidePanelShare` (decision 7) is written to `lemonify-preferences` and read back on rehydration; a stored value that is out of range or unknown is brought back to the default in `mergePreferences`.
- [x] Move `sort` and `locked` from their components into `useUiStore` (`librarySort`, `keepProportions`) with setters, and add them, `panelCollapsed` and `workflowSidePanelShare` to `StoredPreferences` and `partialize`; the share is clamped by `clampSidePanelShare` (`src/features/workflows/side-panel-share.ts`) when set and when read back.
- [x] Parity: the tables in `scripts/images/commands/parity.ts` cover services and `DocumentChange` kinds, not stores, so nothing is registered; `parity.test.ts` is unchanged.

## 2. Library search in the URL

- [x] Tests first (component, then Playwright): `/library?q=…` shows the filtered list and keeps it after reload, back and forward (decision 2); an invalid `q` is ignored; the selection is still not kept (decision 3).
- [x] Validate the `/library` search params with a Zod schema in the route, and read and write `query` there instead of `useState` (`src/features/library/library-search.ts`). The box keeps its own text and writes the address 250 ms after the last key (`use-library-query.ts`), so quick typing loses no letter, and follows the address when back or forward changes it.
- [ ] Screenshots of the library page restored from a URL with a search.
