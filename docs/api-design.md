# API design

Only the keyboard shortcuts endpoints are built; the [API to-do](api-todo.md) says in what order it will be. It describes what each screen needs, what the backend returns, and the layers every request goes through, for the website, other apps and scripts, and agents over MCP. The protocol is REST, described by an OpenAPI document (decision 11). The decisions continue the numbers of the [server data to-do](server-data-todo.md), which says how the website keeps what it reads.

## Decisions

All agreed on 2026-12-22.

| #   | Decision                                            | Status  | Rule                                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 11  | Which protocol?                                     | Decided | REST with OpenAPI: one API for the website, other apps and scripts.                                                                                                                                                                                                 |
| 12  | What are the layers?                                | Decided | API, handler, service, DAO. The API layer only calls the handler layer. The handler takes everything from the context and puts it in the shape the service takes. The service does all the validation and passes it to the DAO. Only the DAO accesses the database. |
| 13  | Who may call how many?                              | Decided | An API endpoint calls one handler, and a handler calls one service. A service can call many DAOs, and different services can call the same DAO.                                                                                                                     |
| 14  | How are the layers written?                         | Decided | As classes, each with the methods to access its resource.                                                                                                                                                                                                           |
| 15  | What do agents use?                                 | Decided | An MCP endpoint, which reuses the same layers.                                                                                                                                                                                                                      |
| 16  | What does a screen load?                            | Decided | Only what it uses. There is no endpoint that loads everything for the app. Who you are comes from the user service.                                                                                                                                                 |
| 17  | May a service call another service?                 | Decided | Yes, one way only, never in a circle.                                                                                                                                                                                                                               |
| 18  | Where does MCP join the layers?                     | Decided | MCP tools call the services, through thin handlers of their own.                                                                                                                                                                                                    |
| 19  | How are lists paged?                                | Decided | By cursor. Opening the library loads a page of images, not every image. Things such as the LUT categories and the AI tools are not paged.                                                                                                                           |
| 20  | Where are search, sort, paging and select all kept? | Decided | On all routes, not only the library: search, sort and paging are in the URL, as search params, and saved in the browser, in localStorage. Select all is in the URL.                                                                                                 |
| 21  | What does select all select?                        | Decided | All of them, not only what is visible.                                                                                                                                                                                                                              |
| 22  | How do other apps and scripts sign in?              | Decided | With API keys.                                                                                                                                                                                                                                                      |
| 23  | How do agents sign in over MCP?                     | Decided | With OAuth.                                                                                                                                                                                                                                                         |
| 24  | Where are rate limits kept?                         | Decided | In Valkey, not in memory, using only features it shares with Redis.                                                                                                                                                                                                 |
| 25  | Can it run on several servers?                      | Decided | Designed for several, launched on one.                                                                                                                                                                                                                              |
| 26  | Which oRPC version?                                 | Decided | Version 1, the stable release (1.17.4). It moves to version 2 once that is stable.                                                                                                                                                                                  |

## The layers

| Layer   | Takes                                                 | Does                                                                                              | Never                                        |
| ------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| API     | A request                                             | Middleware (who is asking, rate limit, CSRF, errors), then calls one handler and sends its answer | Reads a service or a DAO                     |
| Handler | The context: the signed-in user, path, query and body | Puts them in the shape the service takes, calls one service method, returns its answer            | Validates, decides or joins several services |
| Service | The user and an input it does not trust yet           | Validates with Zod, checks ownership, applies the rules, calls the DAOs                           | Knows about HTTP or the database driver      |
| DAO     | Values that are already checked                       | One whole database operation                                                                      | Holds a rule                                 |

```ts
class DocumentHandler {
  readonly #documents: DocumentService

  constructor(documents: DocumentService) {
    this.#documents = documents
  }

  rename({ actor, params, body }: HandlerContext): Promise<DocumentSummary> {
    return this.#documents.rename(actor, { id: params.id, name: body.name })
  }
}
```

### Who is asking

| Who                    | How they sign in                                                                 |
| ---------------------- | -------------------------------------------------------------------------------- |
| The website            | Better Auth: email and password, with a session cookie                           |
| Other apps and scripts | An API key (decision 22)                                                         |
| Agents, over MCP       | OAuth: the person approves each agent once and can remove it later (decision 23) |

Middleware works out who is asking and puts the user, and whether they may only read, in the context. From there every request is the same: the handler passes the user to the service, and the service checks they own what they ask for.

- **API keys:** the person makes one in their account settings or with the CLI, names it, chooses read only or full access, and can cancel it at any time. The key is shown once and only its hash is stored. Each key has its own rate limit.
- **CSRF** checks are for the session cookie only; a key or an OAuth token is never sent by a browser on its own.
- A key or an agent cannot make API keys, approve agents or change the account; only the signed-in person can.
- The installed Better Auth (1.7.25) has neither an API key nor an OAuth server plugin in its own package. Check its separate packages before building either.

### How far today's code is from this

| Layer   | Today                                                                                                                                                   | To change                                |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| API     | 99 server functions, and 23 route files under `src/routes/api`, one of them Better Auth's and one the 404                                               | One API layer instead of two             |
| Handler | Missing. The work is written inside each server function and route: some reshape the answer, and `getJobs` calls its service once for each job          | A handler class for each service         |
| Service | Classes already, built in `src/server/composition.ts`. Validation is split: 83 `.validator()` calls in the server functions, and again in many services | All validation in the service            |
| DAO     | Classes already, behind interfaces, one for each resource. Outside them only Better Auth, migrations and startup touch the database                     | Queries that read only what a list shows |

Fourteen services call another service, mostly `JobService` to queue work (decision 17). Credits, sign-in options and the live updates address have no service of their own.

## What each route needs

"On open" is what the route needs to show itself. "When used" is asked for only when that part is opened or chosen.

| Route                 | On open                                                                                                                        | When used                                                                                | Loaded today without being used                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Every signed-in route | Who you are, keyboard shortcuts, the live updates address                                                                      | Credits; text reading script                                                             |                                                                               |
| `/`                   | The 8 newest documents and 5 newest workflows, as summaries                                                                    | Library images, for "Open library image"                                                 | Every document and workflow, the workflows in full                            |
| `/documents/{id}`     | The document, what is needed to draw it, the document list for the sidebar, AI tools with their models                         | Results; export formats; LUTs; library images; workflow names, for a layer that uses one | Workflows in full                                                             |
| `/workflows/{id}`     | The workflow, the names and sizes of its input images, its runs, the workflow list for the sidebar, AI tools with their models | Export formats; LUTs; library images                                                     | The document list; the whole image library, for the names of the input images |
| `/library`            | A page of images; or a page of search results                                                                                  | What uses an image, its caption and its text; workflow names, for "Add to workflow"      | Documents; workflows in full; every image at once                             |
| `/luts`               | A page of the person's LUTs, a page of standard LUTs, the categories                                                           | What uses a LUT; library images, to choose the sample picture                            | Documents; workflows in full; every library image                             |
| `/sign-in`            | Sign-in options                                                                                                                |                                                                                          |                                                                               |
| `/reset-password`     | Nothing                                                                                                                        |                                                                                          |                                                                               |

Closing a document or workflow also reads both lists, to find which item to go back to. It needs only the ids this tab visited, which the browser already holds.

Documents, workflows, library images, LUTs and AI tools are used by several routes. They are shared through the website's cache, each under its own key, so moving between routes asks only for what is missing.

## Endpoints

One handler for each service. "Summary" means only what a list shows.

### Users and settings

| Endpoint                                         | Handler → service                                     | Returns                                                              |
| ------------------------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------- |
| `GET /users/me`                                  | `UserHandler` → `UserService`                         | Id, name, email                                                      |
| `GET /auth/options`, `/auth/*`                   | `AuthHandler` → `AuthService` (new, over Better Auth) | Whether email is on; sign-in, sign-up, reset                         |
| `GET`, `POST /api-keys`, `DELETE /api-keys/{id}` | `ApiKeyHandler` → `ApiKeyService` (new)               | Each key's name, access and when it was last used; the new key, once |
| `GET /agents`, `DELETE /agents/{id}`             | `AgentAccessHandler` → `AgentAccessService` (new)     | The agents the person approved                                       |
| `GET`, `PUT /keybindings`                        | `KeybindingHandler` → `KeybindingService`             | The shortcuts in force                                               |
| `GET`, `PUT /text-script`                        | `TextReadingHandler` → `TextReadingService`           | The script text is read in, and the choices                          |
| `GET /realtime`                                  | `RealtimeHandler` → `RealtimeService` (new)           | Where to connect for live updates                                    |
| `GET /credits`                                   | `CreditHandler` → `CreditService` (new)               | Who made the models and LUTs                                         |

### Documents

| Endpoint                                                                                                                                                                             | Handler → service                                 | Returns                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | --------------------------------------------------------- |
| `GET /documents?sort&limit&after`                                                                                                                                                    | `DocumentHandler` → `DocumentService`             | Summaries: id, name, original image, revision, date       |
| `POST /documents`                                                                                                                                                                    | same                                              | The new document; from an image, or blank                 |
| `GET /documents/{id}`                                                                                                                                                                | same                                              | The document, its images, revision, nearest undo and redo |
| `PATCH /documents/{id}`                                                                                                                                                              | same                                              | The summary; renames or moves it in the list              |
| `DELETE /documents/{id}`                                                                                                                                                             | same                                              | Nothing                                                   |
| `POST /documents/{id}/changes`, `/undo`, `/redo`                                                                                                                                     | same                                              | The new revision, what changed, and its summary           |
| `GET /documents/{id}/file`, `POST /documents/import`                                                                                                                                 | `DocumentBundleHandler` → `DocumentBundleService` | The document as a file; the imported document             |
| `POST /documents/from-workflow`, `POST /workflows/from-document`, `GET /documents/{id}/input-layers`, `POST /documents/{id}/embedded-layers`, `POST /workflows/{id}/embedded-layers` | `CreateFromHandler` → `CreateFromService`         | What was made; the layers to choose from                  |

### Drawing and exporting

| Endpoint                                                                                                                                           | Handler → service                           | Returns                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /documents/{id}/drawing`                                                                                                                      | `RenderHandler` → `RenderService`           | Everything needed to draw it: image sizes, strokes, which AI results exist, LUTs |
| `GET /drawing/{kind}/{id}`                                                                                                                         | same                                        | One such thing, when something new is used                                       |
| `POST /documents/{id}/previews`, `/thumbnails`, `/picture-tiles`, `/ai-steps/{stepId}/runs`, `/exports`, and the first three for `/workflows/{id}` | same                                        | The queued job                                                                   |
| `GET` a render, a picture's size or one of its tiles, for a document or workflow                                                                   | same                                        | The picture                                                                      |
| `DELETE /documents/{id}/unused-results`                                                                                                            | same                                        | How many were removed                                                            |
| `GET /export-formats`                                                                                                                              | same                                        | The formats this server can write                                                |
| `GET /preview-copies/{sources or results}/{id}` and its tiles                                                                                      | `PreviewCopyHandler` → `PreviewCopyService` | The size, or a tile                                                              |
| `POST /documents/{id}/lut-exports`                                                                                                                 | `LutExportHandler` → `LutExportService`     | The LUT, and the steps it left out                                               |

### Layer tools

All under `/documents/{id}`. They work something out from a layer's pixels; the four AI ones can also do the work in the browser and send back the result.

| What                                                                                                | Handler → service                                     |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Paint bucket stroke, magic wand area                                                                | `PaintBucketHandler` → `PaintBucketService`           |
| Selection outline, mask view, load a mask as a selection, copy or move a mask                       | `MaskHandler` → `MaskService`                         |
| Color Range as a selection or a mask part                                                           | `ColourRangeHandler` → `ColourRangeService`           |
| Mask from transparency                                                                              | `TransparencyMaskHandler` → `TransparencyMaskService` |
| Click to select: queue, preview, the layer's picture, add the matte                                 | `ClickSelectHandler` → `ClickSelectService`           |
| Remove background, sky, face, person and depth masks: queue, the layer's picture, add the matte     | `OnnxMaskHandler` → `OnnxMaskService`                 |
| Object removal: queue, the layer's picture, add the fill                                            | `ObjectRemovalHandler` → `ObjectRemovalService`       |
| Portrait focus: queue the depth, the picture before, save the depth, focus at a point, read a depth | `PortraitFocusHandler` → `PortraitFocusService`       |
| AI steps in the browser: which tool, the picture before, save the result                            | `BrowserAiStepHandler` → `BrowserAiSteps`             |

### Workflows, runs and jobs

| Endpoint                                                                                                  | Handler → service                     | Returns                                                                          |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /workflows?sort&limit&after`                                                                         | `WorkflowHandler` → `WorkflowService` | Summaries: id, name, date                                                        |
| `POST /workflows`                                                                                         | same                                  | The new workflow                                                                 |
| `GET /workflows/{id}`                                                                                     | same                                  | The workflow, its input images' names and sizes, revision, nearest undo and redo |
| `PATCH`, `DELETE /workflows/{id}`                                                                         | same                                  | The summary; nothing                                                             |
| `POST /workflows/{id}/changes`, `/undo`, `/redo`                                                          | same                                  | The new revision, what changed, and its summary                                  |
| `GET`, `POST /workflows/{id}/runs`                                                                        | same                                  | A page of runs; the started run                                                  |
| `GET`, `DELETE /workflow-runs/{id}`, `POST /workflow-runs/{id}/cancel`, `GET /workflow-runs/{id}/archive` | same                                  | The run; its images as a zip                                                     |
| `GET /jobs?ids`, `POST /jobs/{id}/cancel`                                                                 | `JobHandler` → `JobService`           | State, progress and result                                                       |

A run that is going is read again when a live update says it changed, not every second as today.

### Library, results and LUTs

| Endpoint                                                                                          | Handler → service                           | Returns                                                                   |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| `GET /images?sort&limit&after`                                                                    | `SourceHandler` → `SourceService`           | A page of summaries: id, file name, type, size, width, height             |
| `POST /images`, `GET /images/{id}/file`, `GET /images/{id}/usage`, `POST /images/delete`          | same                                        | The image; its file; what uses it; which were deleted or refused, and why |
| `GET /images/search`, `/images/{id}/similar`, `/images/search/waiting`                            | `SearchHandler` → `SearchService`           | A page of matches; how many wait to be indexed                            |
| `GET`, `PUT /images/{id}/caption`                                                                 | `CaptionHandler` → `CaptionService`         | The caption                                                               |
| `GET /images/{id}/text`                                                                           | `TextReadingHandler` → `TextReadingService` | The text read in it                                                       |
| `GET /results?documentId`, `GET /results/usage`, `GET /results/{id}/file`, `DELETE /results/{id}` | `ResultHandler` → `ResultService`           | AI results and exports; space used; the file                              |
| `GET /luts`, `GET /luts/standard?category&limit&after`, `GET /luts/categories`                    | `LutHandler` → `LutService`                 | Pages of summaries; every category                                        |
| `POST /luts`, `GET /luts/{id}/file?format`, `GET /luts/{id}/usage`, `POST /luts/delete`           | same                                        | The LUT; its file; what uses it; which were deleted or refused            |

### AI tools

| Endpoint                       | Handler → service                                          | Returns                                   |
| ------------------------------ | ---------------------------------------------------------- | ----------------------------------------- |
| `GET /ai-tools`                | `AiToolHandler` → `AiToolService` (today `AiToolRegistry`) | Every tool with its models, in one answer |
| `GET /ai-models/{name}/{file}` | `OnnxModelHandler` → `OnnxModelService`                    | A model file the browser runs             |

## What an endpoint returns

- A list returns summaries. The full item comes only when one is opened.
- A list that grows with use is paged by cursor (decision 19): `?limit&after=<cursor>` asks for a page, and the answer carries the cursor of the next one, or none at the end. A cursor names the last item by what the list is sorted on and its id, so an image added or deleted while someone scrolls neither repeats nor skips one. The standard LUTs already work this way (`LutService.standardPage`).
- Sorting, filtering and searching a paged list happen in the database, since the browser no longer holds the whole list. The URL of the page holds them, so reload, back and forward keep them and a view can be linked (decision 20).
- Every route has searching, sorting and paging, kept the same way (decision 20): a change by the person sets the URL and localStorage, what is in the URL is used first, and a page opened without any uses what was saved. Opening a link does not change what is saved.
- The place in a paged list is its cursor. It belongs to one search and sort, so changing either starts again from the first page. A list opened part way through can also be read backwards, with `?before=<cursor>`, to reach what comes before.
- A list is one database query that reads only what it shows. Today `DocumentService.list` reads every document in full and then each one's images one at a time, and `WorkflowService.list` sends every workflow in full with its undo history.
- A change returns what changed, with the summary its list shows, so the tab that made it updates that row and does not read the list again (decision 7 of the server data to-do).

### Searching, sorting and paging on every route

Every paged list takes the same parameters, `?q&sort&limit&after&before`, checked by one shared Zod schema in the services, and answers in the same shape. On the website one shared hook reads and writes them, so no route has its own version. What is saved in localStorage is saved for each list, so a search in the library does not change the one in the LUTs.

| Route             | Lists                                                   |
| ----------------- | ------------------------------------------------------- |
| `/`               | Documents and workflows                                 |
| `/documents/{id}` | Documents in the sidebar; results                       |
| `/workflows/{id}` | Workflows in the sidebar; runs                          |
| `/library`        | Images                                                  |
| `/luts`           | The person's LUTs; the standard LUTs, within a category |

- A route with more than one list names each one's parameters in the URL, such as `runs.sort`, so they do not clash.
- Opening another document or workflow from the sidebar keeps the sidebar's parameters in the URL.
- The sidebar's documents have an order the person sets by dragging. That order is one of the sorts, and the one used first; dragging works only in it.
- `/sign-in` and `/reset-password` have no lists.

### Which lists are paged

| Paged by cursor                                                                                                                           | Returned whole                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Library images, library search and similar images, documents, workflows, a workflow's runs, results, the person's LUTs, the standard LUTs | LUT categories, AI tools with their models, export formats, keyboard shortcuts, credits, text reading scripts |

What relies on having the whole list today, and has to change with paging:

- The library sorts by date, name or size in the browser. The database sorts instead. The sort stays saved in localStorage as well as being in the URL (decision 20, and decision 1 of the [UI persistence to-do](ui-persistence-todo.md)).
- "Select all" selects the images shown. It becomes a choice of its own in the URL (decision 20) that means every image the search finds, or the whole library with no search, loaded or not (decision 21). An action on it sends the search and any images taken out of the selection, not a list of ids, and the server works out which images they are. The page shows how many that is, and deleting asks first with that number.
- The sidebar searches documents and workflows in the browser, and a document is dragged to a place in the whole list.
- The names of images, documents and workflows used by a layer are looked up in the whole lists. They come with the document or workflow that uses them instead.

## What the screens would ask for

Not counting pictures. "First" is with nothing in the cache; "again" is moving there later in the same tab. Today's numbers were measured on 2026-12-21; the others are what this design should give.

| Action                             | Today        | First                                      | Again                          |
| ---------------------------------- | ------------ | ------------------------------------------ | ------------------------------ |
| Open a document from the sidebar   | 13           | 3: document, drawing, AI tools             | 2, or 0 for one already opened |
| Open a workflow from the home page | Not measured | 4: workflow, runs, workflow list, AI tools | 2, or 0 for one already opened |
| Open the LUTs                      | Not measured | 3: LUTs, standard page, categories         | 0                              |
| Hover over a document              | 9            | 0                                          | 0                              |
| Hide the bottom layer              | 13           | 1                                          | 1                              |
