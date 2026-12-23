# Server data to-do

A list of what needs doing, in build order, not a plan. **This is the next work: nothing else is implemented before it is done** (decision 8). The website asks the server for far more than it needs, because nothing caches what it has read and one small change reloads everything. This moves everything read from the server to TanStack Query, so all of it follows one pattern, and leaves Zustand with what exists only in the browser and the documents being edited. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section.

This is about how the website reads what the services already offer, so it needs no new CLI command. Live updates still come from the core ([live updates](live-updates.md)); only what a tab does when it hears one changes.

What each endpoint returns, and the layers behind it, are in the [API design](api-design.md). Each part here is done as its resource is built in the [API to-do](api-todo.md).

## What is wrong today

Measured in the browser on 2026-12-21 with the test account. An open document left alone sends nothing, so re-rendering is not the cause, and `useMemo` or `useCallback` would not fix it.

| Action                      | Requests              | What they are                                                                                                  |
| --------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------- |
| Hover over a document link  | 9                     | `getSessionFn` (1), `listAiTools` (2, the same request twice), `getAiCatalogue` (6, one for each AI step tool) |
| Hide the bottom pixel layer | 13                    | `changeDocument` (1), the 9 above, then `listDocuments`, `listWorkflows` and `getKeybindings` (3)              |
| Hide any other layer        | 1                     | `changeDocument`                                                                                               |
| Open a library image        | Over 30, not measured | Read from the code: it reloads everything itself, and probably again when the live update arrives              |

The picture requests that failed while measuring are not counted; they are section 7.

- **Links preload on hover with no cache:** `defaultPreload: 'intent'` and `defaultPreloadStaleTime: 0` in `src/router.tsx`. The AI tools and their models are the same for every document, but the route of each document and workflow loads them again.
- **The router reloads as a whole:** the root route loads the documents, workflows and key bindings together (`src/features/app/load-app-data.ts`), so `router.invalidate()` for one of them reads them all, with the session and the AI tools. It is called in 17 places, one of them the live updates (`src/features/realtime/use-realtime.ts`).
- **Hiding the bottom layer changes the document's image in the sidebar,** so the server rightly says the list changed (`documents.changed`), and the tab answers by reloading everything.

Server data is held in three places, each with its own way of loading, sharing and refreshing:

| Held in               | What                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Router page data      | Session, document list, workflow list, key bindings, AI tools and their models, sign-in options                                                                                                                                                                                                                                                                    |
| Zustand               | `library-store.ts`: images, results, space used, workflow runs. `lut-store.ts`: LUTs, standard LUTs, their categories. `pipeline-store.ts`: open documents and workflows, previews, thumbnails. `pending-edits-store.ts`: names and key bindings being saved                                                                                                       |
| Local component state | What uses an image or a LUT (`use-source-usage.ts`), captions (`use-image-caption.ts`), text in images (`use-image-text.ts`, `text-script-dialog.tsx`), library search (`use-library-search.ts`), standard LUT pages (`use-standard-lut-pages.ts`), export formats (`use-export-formats.ts`), credits (`credits-dialog.tsx`), the lists in the create-from dialogs |

## Decisions

All agreed on 2026-12-22.

| #   | Decision                                | Status  | Rule                                                                                                                                                                                                                                                            |
| --- | --------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Who owns server data?                   | Decided | TanStack Query owns everything read from the server. Zustand owns what exists only in the browser, plus the documents being edited. Nothing is copied from Query into Zustand, except a document handed to the editor when it is opened.                        |
| 2   | What moves to Query?                    | Decided | All of it, so everything follows the same pattern: documents, workflows, LUTs, the library and the rest, including what is in Zustand today.                                                                                                                    |
| 3   | How are the AI tools loaded?            | Decided | The tools and their models come in one request, once per tab, shared by every document and workflow.                                                                                                                                                            |
| 4   | What is read again after a change?      | Decided | Only what changed. Every "reload everything" call goes, except at sign-in.                                                                                                                                                                                      |
| 5   | Check the session on hover?             | Decided | No.                                                                                                                                                                                                                                                             |
| 6   | How do changes show at once?            | Decided | Editing layers stays in the editor store, with its queue, replay and undo. Everything else uses Query's mutations: show the expected result, and put the old one back if the save fails. What the reply settles is decision 7.                                  |
| 7   | How does a tab hear of its own changes? | Decided | From the reply to the change, which carries the row its list shows, with the expected result shown at once (optimistic) and put back if the save fails. The tab ignores the live update for its own change. Other tabs and the CLI are heard of by live update. |
| 8   | When is this done?                      | Decided | Next, before anything else is implemented.                                                                                                                                                                                                                      |
| 9   | Who owns a workflow being edited?       | Decided | The editor store, like documents. The workflow list is in Query.                                                                                                                                                                                                |
| 10  | Who owns what the canvas draws from?    | Decided | All of it is in Query, with strokes kept for as long as the tab is open.                                                                                                                                                                                        |

## 1. Query in the app

- [x] Add `@tanstack/react-query` and `@tanstack/react-router-ssr-query`, the second so pages still arrive from the server with their data. One `QueryClient` for each request on the server and one for each tab in the browser, so no person's data reaches another.
- [ ] One place for the query keys and options of each kind of data, used by routes, components and live updates alike. Done for documents, AI tools and the session; each other kind comes with its resource.
- [x] Tests first: a Playwright spec that counts server function requests, holding the numbers this to-do ends with: 0 on hover, 1 when any layer is hidden, the bottom one included (decision 7). Measure opening a library image before and after, and hold the number it ends with: over 30 before, 6 now (`e2e/requests.spec.ts`).

## 2. AI tools, and the session on hover

- [x] One server function that answers the AI tools with their models, read once per tab, in place of `loadAiToolEntries` and the second `listAiTools` in the document and workflow routes (decision 3).
- [x] The root route does not ask for the session when a link is only preloaded; it still does on every real visit (decision 5).

## 3. Documents, workflows and key bindings

Every item here is done for documents. What stays open is workflows and key bindings, which move with their endpoints in section 4 of the [API to-do](api-todo.md).

- [ ] The document list, workflow list and key bindings are three queries, read in place of the root route's `useLoaderData()` (decision 1).
- [ ] A change updates its own row of the list from the expected result (the original image from the reply only), then from the reply, without reading the list again; the live update for a change this tab made is ignored (decision 7). Tests: one request for a rename, a move and hiding the bottom layer; a refused change puts the row back.
- [ ] `documents.changed`, `workflows.changed` and `keybindings.changed` each mark only their own query out of date, once no change to it is still being sent (decisions 4 and 7).
- [ ] Rename, reorder and delete, and saving key bindings, are Query mutations (decision 6). `pending-edits-store.ts` is removed.
- [ ] Tests: a live update that arrives while a rename is being sent never shows the old name; a refused rename puts the old name back and says why.
- [ ] Replace `router.invalidate()` in `app-menu-bar.tsx`, `app-sidebar.tsx` (5), `new-document-dialog.tsx`, `use-import-document.ts`, `use-open-image.ts`, `use-keybinding-editor.ts`, `use-open-as-document.ts`, `use-library-actions.ts` (2), `use-realtime.ts`, `add-workflow-dialog.tsx` and `use-create-from.ts`. Only `sign-in-page.tsx` keeps it (decision 4).
- [ ] The create-from dialogs read the same lists instead of asking for their own.

## 4. Library

- [ ] Images, results, space used and workflow runs move from `library-store.ts` to queries; upload, delete, clear and the run actions become mutations (decisions 2 and 6).
- [ ] Lists on every route are read a page at a time by cursor, with search, sort and paging in the URL and saved in localStorage, and select all in the URL (decisions 19 to 21 of the [API design](api-design.md)).
- [ ] What uses an image, captions, text in images and library search become queries. The counters that ask for them again (`usageVersion`, `searchVersion`, `captionVersion`, `textVersion`, `resultsVersion`) go, replaced by marking the query out of date.
- [ ] `library-store.ts` is removed.

## 5. LUTs

- [ ] The person's LUTs, the standard LUTs, their categories and pages, and what uses a LUT become queries; the standard ones never change while the app runs, so they are read once (decision 2).
- [ ] Import and delete become mutations. The progress of an import exists only in the browser, so it stays in Zustand.

## 6. The rest

- [ ] Export formats, credits and sign-in options become queries.
- [ ] After a lost connection, or when the tab is shown again, what is on screen is read again and the rest is only marked out of date.
- [ ] Signing out or changing account empties the query cache.
- [ ] Workflows being edited stay in `pipeline-store.ts`, opened from the server once like documents (decision 9).
- [ ] What the canvas draws from moves to Query, last (decision 10): what `plan-input-cache.ts` holds (images, documents and workflows used as layers, paintings' strokes, whether AI results and depths exist, LUTs) and the server's previews and thumbnails in `pipeline-store.ts`. The drawing code reads the cache directly, without subscribing a component to it. The edits themselves, their order, saving and undo, stay in the editor store.
- [ ] Strokes are kept under the id of the painting's newest stroke, with `gcTime` and `staleTime` of `Infinity` set once for their key, and removed only when their document is deleted. A finished stroke is added as a new entry before it is sent, so a refused save or an undo shows the old painting without a request. Tests for each.
- [ ] Measure painting with `pnpm bench:engine-fps` before and after, and the memory a heavily painted document takes.
- [ ] A test that fails when a component or store calls a reading server function without going through a query, as `server-fns.test.ts` does for the middleware.

## 7. Found while measuring

- [ ] Preview copies fail on the test account's document ("The preview copy could not be made.", 503 from `/api/preview-copies/sources/<id>/info`) and are asked for again after every change. The cause is that the image files are missing from this worktree's `.data/sources`, while the database still lists them. Do not ask again for one that failed until something changes.
- [x] Loading pictures has its own rate limit (`picture`, 3,000 a minute), apart from the 300 a minute for what a person does (`src/server/http/rate-limiter.ts`).

## 8. Documentation

- [x] `docs/architecture.md`: who owns which data and why (decision 1). `docs/live-updates.md`: what a tab does with each event now. `README.md`: `src/store/` is for what exists only in the browser and the documents being edited.
- [x] `CLAUDE.md`: the rule of decision 1, so new features follow it.
