# API design

All of it is built. Health checks, metrics, alerts, activity and webhooks are described in [running it](running-it.md). It describes what each screen needs, what the backend returns, and the layers every request goes through, for the website, other apps and scripts, and agents over MCP. The protocol is REST, described by an OpenAPI document (decision 11). The decisions continue the numbers of the [server data to-do](server-data-todo.md), which says how the website keeps what it reads.

## Decisions

Decisions 11 to 28 agreed on 2026-12-22, 29 and 31 on 2026-12-23, and 32 and 33 on 2026-12-24. Decision 30 is deferred.

| #   | Decision                                            | Status   | Rule                                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 11  | Which protocol?                                     | Decided  | REST with OpenAPI: one API for the website, other apps and scripts.                                                                                                                                                                                                 |
| 12  | What are the layers?                                | Decided  | API, handler, service, DAO. The API layer only calls the handler layer. The handler takes everything from the context and puts it in the shape the service takes. The service does all the validation and passes it to the DAO. Only the DAO accesses the database. |
| 13  | Who may call how many?                              | Decided  | An API endpoint calls one handler, and a handler calls one service. A service can call many DAOs, and different services can call the same DAO.                                                                                                                     |
| 14  | How are the layers written?                         | Decided  | As classes, each with the methods to access its resource.                                                                                                                                                                                                           |
| 15  | What do agents use?                                 | Decided  | An MCP endpoint, which reuses the same layers.                                                                                                                                                                                                                      |
| 16  | What does a screen load?                            | Decided  | Only what it uses. There is no endpoint that loads everything for the app. Who you are comes from the user service.                                                                                                                                                 |
| 17  | May a service call another service?                 | Decided  | Yes, one way only, never in a circle.                                                                                                                                                                                                                               |
| 18  | Where does MCP join the layers?                     | Decided  | MCP tools call the services, through thin handlers of their own.                                                                                                                                                                                                    |
| 19  | How are lists paged?                                | Decided  | By cursor. Opening the library loads a page of images, not every image. Things such as the LUT categories and the AI tools are not paged.                                                                                                                           |
| 20  | Where are search, sort, paging and select all kept? | Decided  | On all routes, not only the library: search, sort and paging are in the URL, as search params, and saved in the browser, in localStorage. Select all is in the URL.                                                                                                 |
| 21  | What does select all select?                        | Decided  | All of them, not only what is visible.                                                                                                                                                                                                                              |
| 22  | How do other apps and scripts sign in?              | Decided  | With API keys.                                                                                                                                                                                                                                                      |
| 23  | How do agents sign in over MCP?                     | Decided  | With OAuth.                                                                                                                                                                                                                                                         |
| 24  | Where are rate limits kept?                         | Decided  | In Valkey, not in memory, using only features it shares with Redis.                                                                                                                                                                                                 |
| 25  | Can it run on several servers?                      | Decided  | Designed for several, launched on one.                                                                                                                                                                                                                              |
| 26  | Which oRPC version?                                 | Decided  | Version 1, the stable release (1.17.4). It moves to version 2 once that is stable.                                                                                                                                                                                  |
| 27  | How long does an old API version keep working?      | Decided  | 6 months after the version that replaces it.                                                                                                                                                                                                                        |
| 28  | When to build cloud file storage?                   | Decided  | Now, in Cloudflare R2, through its S3-compatible API.                                                                                                                                                                                                               |
| 29  | Tie each bucket to its database?                    | Decided  | Yes. Each bucket is marked with the database it belongs to, and the app refuses to start when they do not match. Decided 2026-12-23.                                                                                                                                |
| 30  | How many workers may index?                         | Deferred | On 2026-12-23, until the [worker servers](worker-servers-todo.md) are built.                                                                                                                                                                                        |
| 31  | What runs on the worker machines?                   | Decided  | All background work: AI, indexing, previews, exports and workflow runs, on machines of their own. Decided 2026-12-23; building it is deferred ([worker servers](worker-servers-todo.md)).                                                                           |
| 32  | How do rented GPUs get their work?                  | Decided  | Through a cloud adapter behind `AiEngine`. The rented GPU gets short-lived links to the pictures, never database or R2 keys. Decided 2026-12-24; not built yet ([AI tools to-do](ai-tools-todo.md#cloud-gpu-build)).                                                |
| 33  | Do people see where server AI runs?                 | Decided  | No. They choose Browser or Server where a tool offers both. The owner sets `local` or `cloud` for each tool. Decided 2026-12-24.                                                                                                                                    |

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

- **API keys** (built): the person makes one in their account settings or with the CLI, names it, chooses read only or full access, and can cancel it at any time. The key is shown once and only its hash is stored. Each key has its own rate limits. How a key is checked is in [authentication](authentication.md#api-keys).
- **CSRF** checks are for the session cookie only; a key or an OAuth token is never sent by a browser on its own.
- A key or an agent cannot make API keys, approve agents, see or change webhooks, read the activity or change the account; only the signed-in person can.
- **Agents** (built): Better Auth's own packages for OAuth servers and MCP, at the version of Better Auth itself (1.7.25), sign agents in as the MCP specification of 2026-07-28 asks. The person approves an agent on the website, chooses read only or full access, and can remove it at any time. How is in [authentication](authentication.md#agents); what agents can do is in [Agents over MCP](#agents-over-mcp). API keys are our own, for the reasons in [authentication](authentication.md#api-keys).

### How the layers are kept

| Layer   | Where                                                                                   | What a test refuses                                            |
| ------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| API     | `src/features/*/*-contract.ts` and `src/server/api`, behind `src/routes/api/v1.$.ts`    | A server function, or another route under `/api` but sign-in's |
| Handler | `src/server/handlers`, a class for each service                                         | A method that calls anything but one method of its service     |
| Service | `src/server/services`, built in `src/server/composition.ts`                             | Services that call each other in a circle                      |
| DAO     | `src/server/dao`, behind interfaces; only Better Auth, migrations and startup are apart | A query anywhere else                                          |

A service takes what it is asked as it was sent and checks it against its Zod schema, so the API and the CLI are held to the same rules.

## What each route needs

"On open" is what the route needs to show itself. "When used" is asked for only when that part is opened or chosen.

| Route                 | On open                                                                                                                        | When used                                                                                | Loaded before without being used                                              |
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

| Endpoint                                                                                                                  | Handler → service                                | Returns                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `GET /users/me`                                                                                                           | `UserHandler` → `UserService`                    | Id, name, email                                                                                          |
| `GET /auth/options`, `/auth/*`                                                                                            | `AuthHandler` → `AuthService` (over Better Auth) | Whether email is on; sign-in, sign-up, reset                                                             |
| `GET`, `POST /api-keys`, `DELETE /api-keys/{id}`                                                                          | `ApiKeyHandler` → `ApiKeyService`                | Each key's name, access and when it was last used; the new key, once                                     |
| `GET /agents`, `DELETE /agents/{id}`                                                                                      | `AgentAccessHandler` → `AgentAccessService`      | The agents the person approved                                                                           |
| `GET`, `POST /webhooks`, `DELETE /webhooks/{id}`, `POST /webhooks/{id}/turn-on`, `/test`, `GET /webhooks/{id}/deliveries` | `WebhookHandler` → `WebhookService`              | Where the person's apps are told that a job or run ended; the new one's secret, once; a page of messages |
| `GET /activity?sort&limit&after&before`                                                                                   | `ActivityHandler` → `ActivityService`            | A page of what was done with the account                                                                 |
| `GET`, `PUT /keybindings`                                                                                                 | `KeybindingHandler` → `KeybindingService`        | The shortcuts in force                                                                                   |
| `GET`, `PUT /text-script`                                                                                                 | `TextReadingHandler` → `TextReadingService`      | The script text is read in, and the choices                                                              |
| `GET /openapi.json`                                                                                                       | `ApiDocumentHandler` → `ApiDocumentService`      | The OpenAPI document                                                                                     |
| `GET /realtime`                                                                                                           | `RealtimeHandler` → `RealtimeService`            | Where to connect for live updates                                                                        |
| `GET /credits`                                                                                                            | `CreditHandler` → `CreditService`                | Who made the models and LUTs                                                                             |

### Documents

| Endpoint                                                                                                                                                                             | Handler → service                                 | Returns                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------- |
| `GET /documents?q&sort&limit&after&before`                                                                                                                                           | `DocumentHandler` → `DocumentService`             | Summaries: id, name, original image, revision, date           |
| `POST /documents`                                                                                                                                                                    | same                                              | The new document; from an image, or blank                     |
| `GET /documents/{id}`                                                                                                                                                                | same                                              | The document, its images, revision, nearest undo and redo     |
| `PATCH /documents/{id}`                                                                                                                                                              | same                                              | The summary; renames or moves it in the list                  |
| `DELETE /documents/{id}`                                                                                                                                                             | same                                              | Nothing                                                       |
| `POST /documents/{id}/changes`, `/undo`, `/redo`                                                                                                                                     | same                                              | The whole document as it now is, its summary's facts included |
| `GET /documents/{id}/file`, `POST /documents/import`                                                                                                                                 | `DocumentBundleHandler` → `DocumentBundleService` | The document as a file; the imported document                 |
| `POST /documents/from-workflow`, `POST /workflows/from-document`, `GET /documents/{id}/input-layers`, `POST /documents/{id}/embedded-layers`, `POST /workflows/{id}/embedded-layers` | `CreateFromHandler` → `CreateFromService`         | What was made; the layers to choose from                      |

### Drawing and exporting

| Endpoint                                                                                                                                           | Handler → service                           | Returns                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /documents/{id}/drawing`                                                                                                                      | `RenderHandler` → `RenderService`           | Everything needed to draw it: image sizes, strokes, which AI results exist, LUTs |
| `GET /drawing/{kind}/{id}`                                                                                                                         | same                                        | One such thing, when something new is used                                       |
| `POST /documents/{id}/previews`, `/thumbnails`, `/picture-tiles`, `/ai-steps/{stepId}/runs`, `/exports`, and the first three for `/workflows/{id}` | same                                        | The queued job                                                                   |
| `GET /documents/{id}/renders/{kind}/{key}`, `/pictures/{key}` and `/pictures/{key}/tiles/{tile}`, and the same for `/workflows/{id}`               | same                                        | The picture; a picture's size; one of its tiles                                  |
| `DELETE /documents/{id}/unused-results`                                                                                                            | same                                        | How many were removed                                                            |
| `GET /export-formats`                                                                                                                              | same                                        | The formats this server can write                                                |
| `GET /preview-copies/images/{id}`, `GET /preview-copies/ai-results/{key}`, and their `/tiles/{tile}`                                               | `PreviewCopyHandler` → `PreviewCopyService` | The size, or a tile                                                              |
| `POST /documents/{id}/lut-exports`                                                                                                                 | `LutExportHandler` → `LutExportService`     | The LUT, and the steps it left out                                               |

### Layer tools

`…` is `/documents/{id}`. They work something out from a layer's pixels. The AI ones either queue a job on the server or, under `/made`, take what a model in the browser made.

| Endpoint                                                                                                                                          | Handler → service                                     | Returns                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------ |
| `POST …/layers/{layerId}/bucket-strokes`, `…/layers/{layerId}/wand-areas`                                                                         | `PaintBucketHandler` → `PaintBucketService`           | The stroke; the area                                                           |
| `GET …/steps/{stepId}/mask/as-selection-on/{layerId}`, `…/mask/as-mask-of/{toId}`, `POST …/steps/{stepId}/mask-views`, `POST /selection-outlines` | `MaskHandler` → `MaskService`                         | The mask as a selection, or for another layer; the mask or the selection drawn |
| `POST …/layers/{layerId}/colour-range-selections`, `…/steps/{stepId}/colour-range-parts`                                                          | `ColourRangeHandler` → `ColourRangeService`           | A selection; a part of a mask                                                  |
| `POST …/layers/{layerId}/transparency-masks`                                                                                                      | `TransparencyMaskHandler` → `TransparencyMaskService` | The mask                                                                       |
| `GET …/layers/{layerId}/picture`                                                                                                                  | `LayerPictureHandler` → `LayerPictureService`         | The layer's own pixels, for a model in the browser                             |
| `POST …/steps/{stepId}/click-selections`, `…/click-selections/previews`, `…/click-selections/made`                                                | `ClickSelectHandler` → `ClickSelectService`           | A job; a job; the document with the browser's matte added                      |
| `POST …/steps/{stepId}/ai-masks`, `…/ai-masks/made`                                                                                               | `OnnxMaskHandler` → `OnnxMaskService`                 | A job; the document with the browser's matte added                             |
| `POST …/layers/{layerId}/object-removals`, `…/object-removals/made`                                                                               | `ObjectRemovalHandler` → `ObjectRemovalService`       | A job; the document with the browser's fill added                              |
| `POST …/steps/{stepId}/depths`, `…/depths/made`, `…/focus-points`, `GET …/steps/{stepId}/picture-before`, `GET /portrait-depths/{digest}`         | `PortraitFocusHandler` → `PortraitFocusService`       | A job; the document; the picture before; a depth                               |
| `GET …/ai-steps/{stepId}`, `…/picture`, `POST …/ai-steps/{stepId}/results`                                                                        | `BrowserAiStepHandler` → `BrowserAiSteps`             | Which tool and settings; the picture before; the saved result                  |

### Workflows, runs and jobs

| Endpoint                                                                    | Handler → service                     | Returns                                                                          |
| --------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /workflows?q&sort&limit&after&before`                                  | `WorkflowHandler` → `WorkflowService` | A page of summaries: id, name, revisions, date                                   |
| `GET /workflows/free-name?like`                                             | same                                  | A name none of the person's workflows has                                        |
| `POST /workflows`                                                           | same                                  | The new workflow; named "Workflow" and a number when no name is given            |
| `GET /workflows/{id}`                                                       | same                                  | The workflow, its input images' names and sizes, revision, nearest undo and redo |
| `PATCH`, `DELETE /workflows/{id}`                                           | same                                  | The summary; nothing                                                             |
| `POST /workflows/{id}/changes`, `/undo`, `/redo`                            | same                                  | The workflow as it is now                                                        |
| `GET /runs?workflowId&q&sort&limit&after&before`                            | same                                  | A page of runs, of one workflow or all                                           |
| `GET`, `DELETE /runs/{id}`, `POST /runs/{id}/cancel`, `GET /runs/{id}/file` | same                                  | The run; its images as a zip                                                     |
| `GET /jobs?state&kind&documentId&runId&sort&limit&after&before`             | `JobHandler` → `JobService`           | A page of jobs                                                                   |
| `GET /jobs/{id}`, `POST /jobs/{id}/cancel`                                  | same                                  | State, progress and result                                                       |

A run outlives its workflow, so its address does not name one. Each run keeps its number within its workflow, so "Run 3" stays "Run 3" when another is deleted. A run that is going is read again when a live update says it changed, not on a timer.

### Library, results and LUTs

| Endpoint                                                                                                                             | Handler → service                             | Returns                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `GET /images?sort&limit&after&before`                                                                                                | `SourceHandler` → `SourceService`             | A page of summaries, and how many there are: id, file name, type, size, width, height                        |
| `GET /images/look-up?ids`, `GET /images/{id}`                                                                                        | same                                          | Up to 100 images by id, for their names; one image                                                           |
| `POST /images`, `GET /images/{id}/file`, `GET /images/{id}/usage`                                                                    | same                                          | The image; its file; what uses it                                                                            |
| `POST /images/delete`                                                                                                                | same                                          | How many were deleted and refused, and why the first 100 were refused                                        |
| `GET /images/search?q&meaning`, `/images/{id}/similar`, `/images/search/waiting`                                                     | `SearchHandler` → `SearchService`             | A page of matches, and how many there are; how many wait to be indexed                                       |
| `POST /documents/from-images`, `POST /workflows/{id}/images`, `POST /workflows/{id}/runs`                                            | `ChosenImagesHandler` → `ChosenImagesService` | The new documents, at most 100; the workflow; the started run                                                |
| `GET`, `PUT /images/{id}/caption`                                                                                                    | `CaptionHandler` → `CaptionService`           | The caption                                                                                                  |
| `GET /images/{id}/text`                                                                                                              | `TextReadingHandler` → `TextReadingService`   | The text read in it                                                                                          |
| `GET /results?kind&documentId&runId&sort&limit&after&before`, `GET /results/usage`, `GET /results/{id}/file`, `DELETE /results/{id}` | `ResultHandler` → `ResultService`             | A page of AI results, exports and run images; space used; the file                                           |
| `GET /luts?q&sort&limit&after&before`, `GET /luts/standard?category&subcategory&q&sort`                                              | `LutHandler` → `LutService`                   | A page of summaries, and how many there are                                                                  |
| `GET /luts/categories`, `GET /luts/look-up?ids`                                                                                      | same                                          | Every category; up to 100 LUTs by id, for their names                                                        |
| `POST /luts`, `GET /luts/{id}/file?format`, `GET /luts/{id}/usage`                                                                   | same                                          | The LUT, and whether it was `added` or already there; its file, as it is kept without `format`; what uses it |
| `POST /luts/delete`                                                                                                                  | same                                          | How many were deleted and refused, and why the first 100 were refused                                        |
| `GET /luts/{id}/recipe`, `POST /luts/{id}/recipe/changes`, `POST /luts/{id}/recipe/undo`, `POST /luts/{id}/recipe/redo`              | `RecipeHandler` → `RecipeService`             | The person's recipe of the LUT, with its Edit history                                                        |

Several images, or several LUTs, are chosen in one way everywhere (decision 21): `{ ids }`, at most 1,000, or `{ all: true, q, sort, except, count }`, every one `q` finds or the whole library, but for those taken out. `count` is how many the person saw, and the request is refused with `selection_changed` when they are not as many now, so nothing is deleted that was never on the list; the website always sends it. The server works out which they are, so the browser never sends or needs the ids of those it has not loaded.

Each category and subcategory of the standard LUTs is a list of its own on the website: `collection` and `subcategory` in the page's address say which is shown, and each keeps its own search, order and page.

The library page asks for a search twice: with `meaning=false`, which answers at once, and with it, which can wait for the model.

### AI tools

| Endpoint                       | Handler → service                       | Returns                                   |
| ------------------------------ | --------------------------------------- | ----------------------------------------- |
| `GET /ai-tools`                | `AiToolHandler` → `AiToolService`       | Every tool with its models, in one answer |
| `GET /ai-models/{name}/{file}` | `OnnxModelHandler` → `OnnxModelService` | A model file the browser runs             |

## What an endpoint returns

- A list returns summaries. The full item comes only when one is opened.
- A list that grows with use is paged by cursor (decision 19): `?limit&after=<cursor>` asks for a page, and the answer carries the cursor of the next one, or none at the end. A cursor names the last item by what the list is sorted on and its id, so an image added or deleted while someone scrolls neither repeats nor skips one.
- Sorting, filtering and searching a paged list happen in the database, since the browser no longer holds the whole list. The URL of the page holds them, so reload, back and forward keep them and a view can be linked (decision 20).
- Every route has searching, sorting and paging, kept the same way (decision 20): a change by the person sets the URL and localStorage, what is in the URL is used first, and a page opened without any uses what was saved. Opening a link does not change what is saved.
- The place in a paged list is its cursor. It belongs to one search and sort, so changing either starts again from the first page. A list opened part way through can also be read backwards, with `?before=<cursor>`, to reach what comes before.
- A list is one database query that reads only what it shows. Undo history and the steps themselves are never part of it.
- A change returns the document or workflow as it now is, which holds everything its list shows, so the tab that made it updates that row and does not read the list again (decision 7 of the server data to-do).

### Searching, sorting and paging on every route

Every paged list takes the same parameters, `?q&sort&limit&after&before`, checked by one shared Zod schema in the services, and answers in the same shape. On the website one shared hook reads and writes them, so no route has its own version. What is saved in localStorage is saved for each list, so a search in the library does not change the one in the LUTs.

| Route             | Lists                                                   |
| ----------------- | ------------------------------------------------------- |
| `/`               | Documents and workflows                                 |
| `/documents/{id}` | Documents in the sidebar; results                       |
| `/workflows/{id}` | Workflows in the sidebar; runs                          |
| `/library`        | Images                                                  |
| `/luts`           | The person's LUTs; the standard LUTs, within a category |

- A route with more than one list names each one's parameters in the URL, such as `workflows.sort`, so they do not clash. Lists in a side panel or dialog (a workflow's runs, a document's results, what to create from, activity and a webhook's messages) do not belong to the route, and which page of them is shown is not kept.
- Opening another document or workflow from the sidebar keeps the sidebar's parameters in the URL.
- The sidebar's documents have an order the person sets by dragging. That order is one of the sorts, and the one used first; dragging works only in it.
- `/sign-in` and `/reset-password` have no lists.

### Which lists are paged

| Paged by cursor                                                                                                                           | Returned whole                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Library images, library search and similar images, documents, workflows, a workflow's runs, results, the person's LUTs, the standard LUTs | LUT categories, AI tools with their models, export formats, keyboard shortcuts, credits, text reading scripts |

What relied on having the whole list, and changed with paging:

- The library sorted by date, name or size in the browser. The database sorts now. The sort stays saved in localStorage as well as being in the URL (decision 20, and decision 1 of the [UI persistence to-do](ui-persistence-todo.md)).
- "Select all" selected the images shown. It is now a choice of its own in the URL (decision 20) that means every image the search finds, or the whole library with no search, loaded or not (decision 21). An action on it sends the search and any images taken out of the selection, not a list of ids, and the server works out which images they are. The page shows how many that is, and deleting asks first with that number.
- Documents and workflows are searched in the database, documents by name and original file name, and a move names the document it goes before or after, so it needs no more than the page on screen.
- The names of images, documents and workflows used by a layer were looked up in the whole lists. They now come with the document or workflow that uses them, in `used`.

## What every endpoint shares

These are built, in `src/server/api` and `src/features/api`.

### Errors

Every refusal and failure has one shape, and every answer carries `X-Request-Id`:

```json
{
  "data": [],
  "error": "Your keyboard shortcuts were changed somewhere else. Look at them again, then make your change.",
  "code": "out_of_date",
  "field": "revision",
  "requestId": "5f0c…"
}
```

`error` is for people and may be reworded. `code` never changes its meaning; `src/features/api/error-codes.ts` holds them all. `field` is there when one value was wrong. A service gives an error its own code where an app would act on it, and otherwise the code of its kind is used, such as `not_found`. The OpenAPI document lists the codes each endpoint can answer with.

### Doing something once

A `POST` makes or starts something, so it takes an `Idempotency-Key`. The same request sent again with the same key within 24 hours gets the first answer, and nothing is done twice.

| The first request                          | The same one sent again                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Was answered                               | Gets the same answer                                                                        |
| Was refused                                | Is done, since nothing was done before                                                      |
| Is still being worked on                   | `request_in_progress`                                                                       |
| Failed unexpectedly, or its server stopped | `outcome_unknown`: part of it may have been done, so the app looks before it uses a new key |
| Was a different request                    | `idempotency_key_reused`                                                                    |
| Was answered with a secret, such as a key  | `answer_not_kept`: the secret is not stored, so the app undoes it and uses a new key        |

### Changing something

A `PUT` or `PATCH` names the `revision` it was made on, and is refused with `out_of_date` when that is no longer the latest. The DAO checks it in the same statement that saves, so of two changes at once only one is kept.

A document's name and its place in the list have a revision of their own, `detailsRevision`, so a rename is not refused because a layer was edited meanwhile, or the other way round. A move names a neighbour (`place`, with `before` or `after` and a document id), and its new position is halfway between that neighbour and the next, so moving one document writes one row. A rename changes when the document was last changed; a move does not.

### Who may use an endpoint

An endpoint says in its contract who it is for, and one shared check holds every request to it. A key's own rules are in [authentication](authentication.md#api-keys).

| In the contract | Who                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------ |
| Nothing         | Anyone signed in, with the website's cookie or a key; a read only key only when it is a `GET`    |
| `isRead`        | The same, and a read only key too: it works something out and keeps nothing of it for the person |
| `isPersonOnly`  | The person signed in on the website, and no key                                                  |
| `isPublic`      | Anyone, signed in or not                                                                         |

### Its description

`GET /openapi.json` answers with the OpenAPI document, which anyone can read. Its `info.description` is a guide to signing in, paging, trying again and each error, from one text (`src/features/api-docs/api-guide.ts`) that the website's `/developers` page shows above every endpoint. The page is made from the document by our own code, since the website runs no scripts from elsewhere.

### Request ids

The server gives each request an id; one a caller sends is not used. It is in the answer, in every log line the request causes, and on every job it queues. A worker runs the job under that id, so its log lines and the jobs that follow carry it too.

### Rate limits

Each limit is a burst and then a steady rate: one more is allowed every so often, so a person who used up a burst waits a moment, not a minute. The rules are in `src/server/limits/rate-limits.ts`. They are kept in Valkey by one script that runs whole and uses Valkey's own clock, so every web server shares them and a restart does not clear them. Only commands Redis has too are used.

| Limit        | Burst | One more every | Counts                                                                                       |
| ------------ | ----- | -------------- | -------------------------------------------------------------------------------------------- |
| `default`    | 300   | 0.2 s          | Every request not named below                                                                |
| `queue`      | 120   | 0.5 s          | Starting a render or an export                                                               |
| `ai`         | 60    | 1 s            | Starting an AI job or a workflow run                                                         |
| `picture`    | 3000  | 0.02 s         | Pictures, tiles and LUT files                                                                |
| `upload`     | 30    | 2 s            | Uploading, and exporting or importing a document file                                        |
| `realtime`   | 60    | 1 s            | Connecting for live updates                                                                  |
| `auth`       | 30    | 2 s            | Every sign-in route, by address                                                              |
| `agentAuth`  | 300   | 0.2 s          | What an agent's servers ask to sign in: its token, the keys and the addresses, by address    |
| `authEmail`  | 5     | 3 min          | Routes that send an email, by address                                                        |
| `authTarget` | 3     | 20 min         | Emails about one address, whoever asks; only a hash of it is kept                            |
| `work`       | 1200  | 0.05 s         | A person's, a key's or an agent's work: a picture 0, a change 1, a render or upload 5, AI 20 |

An address is counted before the body is read or anyone is looked up; then the person, or the API key or agent in their place, and the work are counted together, and nothing is taken when either refuses. An endpoint names its kind in its contract. Answers say what is left in `RateLimit-Policy` and `RateLimit`, the fields of the IETF draft, and a refusal says when to try again in `Retry-After`.

While Valkey cannot be reached, signing in, signing up and sending email are refused with a 503, since nothing would slow a person guessing passwords. Everything a signed-in person does is let through, changes included: the caps on waiting jobs and storage are in the database and still hold. Reading who is signed in and signing out go on working.

### Agents over MCP

Agents use one address, `POST /mcp` (decision 15), which `src/server/mcp` answers with the official MCP package. Each request stands alone: no session is kept, so any web server can answer the next one. An app of an older revision of the protocol is answered too, but cannot be asked questions.

| Part                           | Where                                                                                                                                                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The endpoint                   | `mcp-endpoint.ts`: the address's limit, the token, that the agent is still approved, the agent's own limits, then the tools                                                                                       |
| The tools                      | `tools/*.ts`, each the size of a task and not of an endpoint, such as `edit`, `look_at` or `run_workflow`; `describe_edits` gives the exact shape of a change when it is needed, so the list of tools stays short |
| Their handlers                 | `src/server/handlers/agent-*-handler.ts`, thin like the API's and held to the same tests (decision 18)                                                                                                            |
| Services for work of that size | `src/server/services/agent-*-service.ts`: several edits in one call, work that is waited for a little, pictures small enough for a model to look at; all through the services the website uses                    |

An agent has limits of its own, apart from its person's and other agents'. Every request takes from `default`, and every use of a tool from `work`, since an app of an older revision can send many uses in one request. A tool that draws, exports or runs AI takes what the same work costs on the website too. Past that the tool answers in words when to go on.

A read only agent that calls a tool that changes something gets a 403 that says which access it lacks, so its app can ask the person for more. A tool answers a refusal in words, with the values that were wrong, since an agent puts its call right from them; anything that broke inside is only in the log.

**Before anything is deleted, the person is asked.** `delete` is the one tool that deletes. It first answers with a question that names what would go, which the agent's app shows its person, and deletes only when it is called again with their yes. The question carries a signed state: it says which call it was about, lasts ten minutes and belongs to one agent of one person, so a yes cannot be made up, used for something else or passed on. An app that cannot ask its person is told to send them to the website, and nothing is deleted. The yes comes from the agent's app, so it is as honest as the app the person approved: the question guards against an agent's mistakes, and read only access and removing it against an app that is not trusted.

### Versions

`docs/api/openapi.v1.json` is the API as apps know it. The tests fail when the code no longer matches it, and `pnpm api:document` saves it again after a change, but refuses one that breaks an app written for the saved one. Before release `--allow-breaking` saves it all the same; after release a breaking change needs a new version.

| Breaks an app                                                            | Does not                                                                       |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| An endpoint, input or answer field that is gone or has another type      | A new endpoint                                                                 |
| An input that becomes required, or a tighter limit on one                | A new optional input, or a looser limit                                        |
| An answer field that is no longer always there, or a new value in a list | A new answer field                                                             |
| A layer, step or change kind that is gone                                | A new layer, step or change kind: an app must pass over kinds it does not know |
| Anything the check cannot judge                                          | A new error code, which apps take by its status                                |

An old version keeps working for 6 months after the version that replaces it (decision 27).

## What the screens would ask for

Not counting pictures. "First" is with nothing in the cache; "again" is moving there later in the same tab. "Before" was measured on 2026-12-21; the others are what this design should give.

| Action                             | Before       | First                                      | Again                          |
| ---------------------------------- | ------------ | ------------------------------------------ | ------------------------------ |
| Open a document from the sidebar   | 13           | 3: document, drawing, AI tools             | 2, or 0 for one already opened |
| Open a workflow from the home page | Not measured | 4: workflow, runs, workflow list, AI tools | 2, or 0 for one already opened |
| Open the LUTs                      | Not measured | 3: LUTs, standard page, categories         | 0                              |
| Hover over a document              | 9            | 0                                          | 0                              |
| Hide the bottom layer              | 13           | 1                                          | 1                              |
