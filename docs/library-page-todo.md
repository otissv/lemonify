# Library page to-do

A list of what needs doing, in build order, not a plan. The library is the User's uploaded images (Sources). Today it is reached only through `ImageLibraryDialog` (`src/features/library/image-library-dialog.tsx`), which is for choosing an image to open, insert or replace with. This adds a **Library page** at `/library` for looking after the images: seeing their details, what uses them, uploading several at once and deleting. The page has no sidebar tab yet; what a Library sidebar would hold is recorded in section 7 and is not built. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section. Every new behaviour gets its website control and its CLI command in the same change, registered in `scripts/images/commands/parity.ts`.

The CLI already reaches everything the library does today: `source list` (id, file name, type, bytes, width, height), `source add <path>`, `source delete <id>`, `document create <sourceId>` and `workflow update|run --sources <ids>`. The page itself is a screen; only what it adds that does something new needs a command.

## Decisions

| #   | Decision          | Rule                                                                                                                                                                                                                                                                                                                                        |
| --- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Own page          | The library is a page at `/library`, not a tab in the existing sidebar. The sidebar is left as it is: `AppSidebar` switches tab only on `/documents/` and `/workflows/`, so on `/library` it keeps the last tab shown.                                                                                                                       |
| 2   | Images only first | The page shows Sources only. AI results and exports join later, with the sidebar (decision 8, sidebar later).                                                                                                                                                                                                                                |
| 3   | Composed parts    | `ImageLibrary` is split into shared parts (a grid, a tile, tile actions) that know nothing about choosing or managing. The dialog assembles tiles you choose from, at its own size; the page assembles tiles you manage, with its own grid size. The `max-h-96 grid-cols-3` sizing belongs to the dialog, not the shared grid.                      |
| 4   | Details panel     | The page brings its own floating panel, as the document and workflow pages do: the menu, then the selected image's details and actions. `/library` joins `PANEL_PATHS` in `app-layout.tsx`, and a `Page.Library` joins the `Page` enum so actions can say they apply there. Which image is selected is screen-only (`screenOnly` in parity). |
| 5   | Used by           | A new `SourceService.usage(actor, id)` returns the documents and workflows that use an image, as `ItemUser[]` (`src/server/services/used-items.ts`). The page shows it in the details panel and disables Delete with the reason; the CLI is `source usage <id>`.                                                                              |
| 6   | Deleting several  | Deleting several images is the existing `delete` once per image; the rule stays in the service. `source delete` takes several ids. Each image that is refused is reported with its reason, and the others are still deleted, on the page and in the CLI alike.                                                                                |
| 7   | Search and sort   | Searching by file name and sorting by date, name or size are screen-only, like the sidebar search (`sidebar-search.ts`). `source list` prints everything they work from.                                                                                                                                                                    |
| 8   | Sidebar later     | A Library sidebar tab is added once AI results and exports join the page, since only then is there something to choose between. It would list collections (Images, AI results, Exports, Unused images); the page shows the grid of the chosen one, and details stay in the page's panel (decision 4, details panel).                         |

## Open question

- [ ] `SourceDao.isReferenced` checks only `document_operands`, so `source delete` refuses an image a document uses but not one a workflow uses as an input or in an image layer. Decide whether deleting an image a workflow uses is refused too, before building decision 5, used by, so "used by" and Delete agree.

## 1. Shared library parts

- [ ] Tests first: the grid lists the images it is given, newest first, with the empty and error states; a tile shows the picture with `alt`, the file name and whatever actions it is given; the existing `image-library.test.tsx` and `image-library-dialog.test.tsx` still pass unchanged in behaviour.
- [ ] Split `src/features/library/image-library.tsx` into the grid, tile and tile action parts (decision 3, composed parts); rebuild `ImageLibraryDialog` from them with no change a User can see.

## 2. The page and how to reach it

- [ ] Tests first (component tests, then Playwright): `/library` lists the images; the home page's Start list has a **Library** link; a new `view.library` action (`src/features/keybindings/actions.ts`, everywhere, with a key in `default-bindings.json` that does not clash) opens the page from the menu and the keyboard; the sidebar tab does not change on `/library` (decision 1, own page).
- [ ] Add `src/routes/library.tsx` and `src/features/library/library-page.tsx`, built from the parts in section 1.
- [ ] Uploading: the **Upload** button and dropping files on the page upload each file through `useLibraryStore.upload`, several at once, with progress and a per-file error.
- [ ] Search by file name and sort by date, name or size (decision 7, search and sort).
- [ ] Parity: the page view is `screenOnly`; no new command, since uploading and listing are `source add` and `source list`.
- [ ] Screenshots of the page with images, empty, and while uploading, checked with the Playwright MCP.

## 3. Details panel

- [ ] Tests first: selecting a tile shows its file name, width and height, type and size in the panel; selecting with Ctrl or Shift selects several; the selection is not saved (decision 4, details panel).
- [ ] Add `Page.Library`, add `/library` to `PANEL_PATHS`, and give the page its floating panel with the menu and the details.
- [ ] Actions on the selection: **Open as new document** (`document create <sourceId>`), **Add to workflow…** (`workflow update <id> --sources`) and **Run workflow on these…** (`workflow run <id> --sources`). All exist in the core and the CLI; confirm `parity.test.ts` still passes.
- [ ] Screenshots of one and of several images selected, checked with the Playwright MCP.

## 4. Used by

- [ ] Settle the open question first.
- [ ] Tests first (service, then CLI, then component): `usage` lists each document and workflow that uses the image, with its name, at any depth of groups and embedded document layers; it is empty for an unused image; it refuses another User's image with the not-found error; `source usage <id>` prints the same list.
- [ ] Add `usage` to `SourceService` and a DAO query for it (decision 5, used by), using `withSchemaTrx` like the other DAO methods; add `source usage` to `scripts/images/commands/source.ts` and to `SOURCE_COMMANDS` in `parity.ts`; update `schema` and the docs.
- [ ] The details panel lists the users as links to them, and Delete is disabled with the reason while the list is not empty.

## 5. Deleting several

- [ ] Tests first: deleting a selection removes the unused images and reports each refused one with its reason, on the page and from `source delete <id> <id>…` (decision 6, deleting several).
- [ ] Let `source delete` take several ids; the page deletes the selection through the same store action, once per image.

## 6. Done when

- [ ] Vitest, `tsc`, `biome check .`, `pnpm build` and the Playwright run (on the production build) all pass.
- [ ] Everything the page does with an image can also be done from the CLI, and `parity.test.ts` passes.

## 7. Later, not now: Library sidebar

- [ ] When AI results and exports join the library, add a Library sidebar tab (decision 8, sidebar later) with the collections Images, AI results, Exports and Unused images. Results are listed per document today (`ResultService.list`), so a list across every document needs a filter for it, and `result list` gets the same option.
