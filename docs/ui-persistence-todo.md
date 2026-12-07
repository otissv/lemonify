# UI state persistence to-do

A list of what needs doing, in build order, not a plan. Some state that affects the user experience is held only in a component's `useState` and is lost on a remount, a reload or a new visit. Two layout fields in [`useUiStore`](../src/store/ui-store.ts) are held but not saved. This moves the preferences into `useUiStore` and saves them through `StoredPreferences` (localStorage, `lemonify-preferences`), and puts the library page's view state in the URL. Everything here is about the screen, so it is `screenOnly` and needs no CLI command. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section.

Search boxes, text drafts, busy flags, notices, dialog fields and auth fields stay in their components.

## Decisions

Proposed on 2026-12-07; none decided yet.

| #   | Decision                                | Status   | Proposal                                                                                                                         |
| --- | --------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Save the library `sort`?                | Proposed | Move it from `library-page.tsx` to `useUiStore` and add it to `StoredPreferences`; it is a preference.                           |
| 2   | Put the library `query` in the URL?     | Proposed | Keep it in the `/library` search params, so back, forward and reload restore it and the view can be linked.                      |
| 3   | Put the library `selection` in the URL? | Proposed | Keep it in the `/library` search params. Library page decision 4 says the selection is not saved, so this reopens that decision. |
| 4   | Save the output panel `mode`?           | Proposed | Move it from `output-panel.tsx` to `useUiStore` and add it to `StoredPreferences`.                                               |
| 5   | Save the aspect-ratio `locked`?         | Proposed | Move it from `use-kept-proportion.ts` to `useUiStore` and add it to `StoredPreferences`.                                         |
| 6   | Save `panelCollapsed`?                  | Proposed | Add it to `StoredPreferences`; a collapsed panel stays collapsed.                                                                |
| 7   | Save `workflowSidePanelShare`?          | Proposed | Add it to `StoredPreferences`, as `sidebarWidth` already is.                                                                     |

## 1. Saved preferences

- [ ] Tests first: each of `sort` (decision 1), output `mode` (decision 4), `locked` (decision 5), `panelCollapsed` (decision 6) and `workflowSidePanelShare` (decision 7) is written to `lemonify-preferences` and read back on rehydration; a stored value that is out of range or unknown is brought back to the default in `mergePreferences`.
- [ ] Move `sort`, `mode` and `locked` from their components into `useUiStore` with setters, and add all five to `StoredPreferences` and `partialize`.
- [ ] Parity: register any new store method as `screenOnly` in `scripts/images/commands/parity.ts` if the tables cover it; confirm `parity.test.ts` passes.

## 2. Library view in the URL

- [ ] Tests first (component, then Playwright): `/library?q=…` shows the filtered list (decision 2); the selection is restored from the URL after reload and back (decision 3); unknown ids in the URL are dropped.
- [ ] Validate the `/library` search params with a Zod schema in the route, and read and write `query` and `selection` there instead of `useState`.
- [ ] Update `docs/library-page-todo.md` decision 4 if decision 3 is taken.
- [ ] Screenshots of the library page restored from a URL with a query and a selection.
