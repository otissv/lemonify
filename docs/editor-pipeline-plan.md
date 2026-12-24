# Editor pipeline plan

Status: everything in this plan is built: the editor's five steps, the Documents rewrite and the server architecture (all five slices of "Build order for the rewrite"). The last phase, launch readiness, is in its own [to-do](launch-readiness-todo.md). "Built" says where each piece lives; the sections after it are the specification it follows, with the settled deviations recorded under "Build decisions". Terms are defined in `docs/glossary.md` and used throughout. What no test checks is listed under "Not checked by the tests". Written so a new session can pick it up without the conversation that produced it.

## Built

Every image is a layer, and a document has an explicit canvas (width, height, background) that the steps are drawn on: see `docs/layer-pipeline.md` for the model, the settings, the render and the migration. Where this plan says "Open image Step" or lists Composite as an editor tool, that file is current.

All of it follows the production bar below: nothing transitional, and the old "version per Apply" model, the in-memory open-image registry and the per-path edit files are gone.

- **Pipeline model**
  - Where: `src/features/pipeline/pipeline.ts`, `document-change.ts`
  - What it does: A Step is `{ kind: 'sharp', op, options }` or `{ kind: 'ai', tool, settings }`, with an `enabled` switch and no canvas position. An edit is one `DocumentChange` (`add-step`, `remove-step`, `move-step`, `set-options`, `set-settings`, `set-enabled`); the client and the server apply it with the same function.
- **Documents and Edit history**
  - Where: `src/server/services/document-service.ts`, `src/server/dao/`
  - What it does: A Document is a row with its Pipeline, `revision` and `history_cursor`; Edit history is reversible patches, at most 100 per Document, with a revision check on every change, undo and redo.
- **Sources**
  - Where: `src/server/services/source-service.ts`, `src/server/tools/source-store.ts`, `src/server/handlers/source-handler.ts`
  - What it does: `POST /api/v1/images` takes raw bytes with `Content-Type` and `X-File-Name`, checks type, magic number, size and rate, and keeps the bytes once in the R2 bucket under `sources/<content hash>`. `GET /api/v1/images/<id>/file` serves one after the ownership check.
- **Rendering**
  - Where: `src/server/render/`, `src/server/tools/image-engine.ts`, `render-store.ts`
  - What it does: `planPipeline` finds where to start (the Source, or the last AI Step with a Result) and which Sharp Steps to apply: Steps that are off are left out, Layers are drawn onto the picture in order, Steps that are not set up or whose second image or layer image is missing are skipped with a plain-words reason, and an AI Step with no Result stops the walk. A preview applies the Steps to the real image, shrinks to at most 2560 px and writes a WebP; a thumbnail does the same at 96 px (shown at 48 px). Renders live in the R2 bucket under `renders/`, with copies in `.data/render-cache/`, named by a SHA-256 of the Source's content hash and the Steps up to that point, so equal keys mean equal pixels; the least recently used copies are removed over 2 GB.
- **AI tools**
  - Where: `src/features/ai/ai-tools.ts`, `src/server/ai/`
  - What it does: A registry entry per tool (`AiToolRegistry`) and one `AiEngine` adapter per tool family. Upscale runs through `UpscaylCliEngine`: a batch is staged as hard links in a work folder, one CLI process runs it, and the finished PNGs are moved to their destinations; cancel stops the process group.
- **Jobs and workers**
  - Where: `src/server/jobs/`, `src/server/services/job-service.ts`
  - What it does: `Scheduler` with a CPU and a GPU pool, the pure `pickNextJob` fairness rule, `pickBatchCompanions` batching, liveness reaping, cancel polling and `onFinished`. Handlers: preview, thumbnail, export, ai-step, run-item.
- **Results**
  - Where: `src/server/services/result-service.ts`, `src/server/tools/result-store.ts`
  - What it does: AI Step outputs, exports and run images are kept in the R2 bucket under `results/` until the User deletes them, with a per-User quota. `/api/v1/results/<id>/file` downloads one.
- **Workflows and runs**
  - Where: `src/server/services/workflow-service.ts`, `src/features/workflows/segments.ts`, `src/server/workflows/run-jobs.ts`
  - What it does: A run is one Job per Source per segment; the run's state is worked out from its Jobs.
- **API**
  - Where: `src/features/*/*-contract.ts`, `src/server/api/`, `src/server/handlers/`, `src/routes/api/v1.$.ts`
  - What it does: One REST API at `/api/v1` for everything the website and other apps ask of the server, files included ([API design](api-design.md)). Every endpoint runs behind the same middleware and calls one handler; a test fails when a server function or another API route is added.
- **CLI**
  - Where: `scripts/images/commands/`
  - What it does: The stateful commands of "CLI commands", over the same services as the API.
- **Web editor**
  - Where: `src/features/documents/`, `pipeline/`, `tools/`, `export/`, `results/`, `workflows/`, `src/routes/`
  - What it does: `/documents/$id` and `/workflows/$id`. Documents are listed by the server for every tab. Each change, undo and redo is sent through a sequential queue and shown at once (optimistic; undo and redo from the Edit history entries sent with the Document), then replaced by the server's Document. Previews and thumbnails are Jobs, polled.
- **Client state**
  - Where: `src/store/ui-store.ts`, `pipeline-store.ts`, `forget-item.ts`, `src/features/pipeline/pipeline-session.ts`, `pipeline-sync.ts`
  - What it does: Three stores, none holding what another holds. The UI store has layout, tools, selections, zoom, the Visit trail, dialogs and the saved per-browser preferences. The pipeline store has every open Document and Workflow as one kind of session (the last state the server confirmed, plus the operations waiting to be sent one at a time, so an edit shows at once), and what is rendered from them: previews, thumbnails and AI runs. The library store has the User's images, the results kept for each document and the runs of each workflow. Sync, undo, redo and the rebase over a change from another tab are written once for both kinds. `forgetItem` drops a deleted item from all three.

**Editor details.**

- A tool can draw on the picture for the step selected in the sidebar (`src/features/overlay/`). `extract` is the first: a box that is dragged and resized over the picture, with the left, top, width and height fields kept beside it. Such a step has two pictures, stacked in its card, like a layer and its mask: the Output above, always the picture through the step (`throughStepId`, `stepsThrough` in `step-input.ts`), and the tool's own picture below, which the tool names in its `overlay-tools.ts` entry (`picture: ToolPictureSource`). Extract's is the picture before the step (`beforeStepId`, `stepsBefore`), because that is what its numbers are measured on, and the tool is drawn on it. The card is composed from `StepPictures` and `StepPicture`, which know nothing about any tool. Both are shown as small pictures on the step's sidebar row (the thumbnail job takes `beforeStepIds`), choosing one selects the step and sets `stepViews` in the UI store, and the canvas shows it; selecting another step goes back to the tool's picture. The CLI has `--before-step` only, and the result carries that picture's size in its own pixels, since the preview is shrunk to 2560 px. The render store keeps that size in a `.size.json` beside each render. The overlay is a child of the canvas box, so it moves and zooms with the picture, and its handles undo the zoom to stay one size. A tool is a file for its controls plus an entry in `overlay-tools.ts`; `BoxEditor` is the shared box. A drag shows a draft and saves one `set-options` change on release (Shift keeps the proportions, Alt resizes about the middle, Escape cancels, arrow keys nudge by 1 pixel or 10 with Shift). The box is cut to the picture, and the overlay waits while an AI step ahead of the step has not run. Guides (rule of thirds, grid, diagonal, triangle, golden ratio, golden spiral) can be drawn inside the box; the choice is a per-browser preference (`overlayGuide` in the UI store) and `grid-guides.ts` makes each as SVG path data fitted to the box. It is screen-only; the same region is set from the CLI with `document step set`, and `document preview --before-step` shows and measures the picture.
- A new Sharp step on the website starts with values that leave the picture as it was (`startingSharpOptions` in `src/features/pipeline/sharp-starting-options.ts`), and Reset to defaults (the `reset-step` change) goes back to them. A resize starts at the size of the picture it acts on, which the pipeline alone does not say, so it has to be measured. When a resize is added, the website asks for the preview through the step it goes after (`throughStepId`, or the whole document at the end) and adds the step once that picture's size is known, or without a size, with a notice, when it cannot be made. Each small picture the thumbnail job makes carries the size of what it shows in its own pixels, and a resize gets a before picture like extract, so the size a reset needs is already on the page. The `reset-step` change carries that size (`size`), as it carries an AI step's starting settings (`ai`), so the change stays pure and the same on the client and the server. `document step reset` measures the picture itself with the same preview. `document step add` fills nothing in, because a script says what it wants. A workflow has no single picture, so a resize there starts and resets with no size. The width and height of a resize sit either side of a chain (`ProportionLock` and `LinkedPair` in `src/components/ui/`, with `useKeptProportion` in `src/lib/`) that keeps their proportion while it is locked, which it is at first. Whether it is locked is one setting for every such pair, `keepProportions` in the UI store, kept in this browser (decision 5 of the [UI persistence to-do](ui-persistence-todo.md)). The proportion is taken when the values arrive, when the chain is locked, from this pair or another, and when the values change from outside (undo, a reset), never from what is typed, so typing digit by digit does not wear it down. The chain is a screen aid and nothing about it is saved in the document, so the CLI sets both numbers itself. Which pairs of an op get the chain is one entry in `SIZE_PAIRS` in `sharp-field-rows.ts`.
- The preview is requested 120 ms after a change. Typing in an options form becomes one Edit history entry after 400 ms, or at once when a field loses focus or the form closes (`use-step-draft.ts`).
- The page has no header. A menu bar at the top of the floating panel holds File (Open image, Open library image, Import document, Export, Close document), Edit (Undo, Redo, Insert image, Replace image, Show original, a view toggle with no entry), View (the Tools, Options, Export and Results panels, the sidebar) and Account (the User's name, Sign out). Pages with no Document get a panel holding only the menu. Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z or Y work from the keyboard, and notices appear for a failed change, a revision conflict or a failed Render.
- Each Document in the sidebar collapses and expands; its Steps are listed in order with a thumbnail, a status line (options set, what a Step still needs, "Out of date", "Rendering 40%" with Cancel, or why it failed), an on/off switch, move buttons, delete and drag to reorder.
- The Tools panel has tabs Tools, Options and Export. Tools is a search box and the groups AI, Geometry, Filters and Colour (39 tools; the Output group is left to Export). An AI Step has Run, not Apply.
- The form fields (`src/features/workflows/fields/`) are a colour control (picker, any CSS colour as text, opacity), a matrix grid (affine 2 × 2, recomb 3 × 3 or 4 × 4, a convolve kernel as wide and high as the Step's width and height), an image chooser over the User's Sources for the boolean operand and join channel images, and a layers editor for composite.
- Export queues an export Job and downloads the Result from `/api/v1/results/<id>/file`. It is refused, with the reason in plain words, while an AI Step has no Result or a Step is not set up.
- The Results panel lists a Document's Results with download, delete and "clear unused"; the workflow page lists a run's progress, cancel, delete and each image's download.

## Documents

Built. An opened image used to be spread across a memory-only id, a path hash and saved edits, so ids differed per tab and server restart, a moved Source orphaned its edits, and images could only be picked in a native dialog on the server's own machine. The web editor now works from any browser, as an add-on to the CLI: images are uploaded as Sources, and the editable thing is a Document with its own record. Terms: `docs/glossary.md`.

- **Standalone**: Lemonify keeps its own Postgres database and disk. It does not use the 365 CMS database or storage.
- **Document record**: Permanent UUID, owner, Source reference, the Pipeline and the Edit history. Replaces `.data/file-edits/*.json`.
- **Source**: Uploaded from the browser and kept as plain files in the R2 bucket under `sources/<content hash>` (images are never stored as database blobs), so the same image uploaded twice is stored once. Replaces the native open dialog and the path registry.
- **Export**: The browser downloads the full-size export Result. Replaces the server's native Save dialog. The CLI writes it to `--out` with the format and options set in the command.
- **Image operands**: The boolean and join channel images in Step 5 are Sources too, uploaded or chosen from the User's own Sources. Replaces the system file dialog in the image chooser.
- **Storage**: Postgres, with Knex migrations, so writes are atomic and Documents can be listed. The render cache stays as plain files.
- **Edit history**: Reversible patches (add, remove, move, set options, switch on or off), one row each, not full Pipeline snapshots. Capped at 100 as now.
- **Authentication**: Better Auth, applied as middleware (see "Middleware"): sign-up and sign-in pages open to anyone, sessions in HTTP-only cookies and CSRF protection. Its tables live in the same Postgres database. No verification or reset email for now: a forgotten password means a new account, and the old Documents are not recoverable (see "Technical decisions").
- **Open Documents**: The server's list of the User's Documents is the source of truth; every tab and device loads it. Replaces the in-memory `OpenedFileRegistry` list.
- **Routes and names**: The editor route is `/documents/$id`; the type is `Document`; the action is "Open image".
- **Upload limits**: Allowed types are checked by content type and magic number, with a size limit, random stored names, and uploads handled one at a time per User (security rules).
- **Existing saved edits**: Dropped, with no migration (production bar).
- **Rendering**: Unchanged: Sharp and the AI tools (Upscayl first) run on the server, so AI tools need the GPU there.

Driver: `pg`. Knex and Better Auth each keep their own `pg` pool on the same `POSTGRES_` settings. Better Auth's tables are what its `generate` command makes for Postgres, created by the starting Knex migration, so one migration history covers the database (see "Technical decisions"). Why Postgres replaced SQLite, and how the processes share it: [architecture](architecture.md).

## Server architecture

Built. Before it there was no queue: a preview rendered as soon as it was asked for, and `UpscaleJobs` held running upscales in memory, so one busy Document or workflow could crowd out the rest and nothing survived a restart. The sections after this one (data model, Edit history patches, interfaces, errors, CLI commands, configuration, testing) are the specification the slices followed. Terms: `docs/glossary.md`.

**Layers.** Each layer talks only to the one below it, through an interface.

- **API**
  - Does: The endpoints of `/api/v1`. After the middleware has run, each handler only calls one service and shapes the response. No checks of its own.
  - Talks to: Services only
- **Services**
  - Does: All the rules: ownership, Pipeline edits, Edit history, planning a render, queueing, running a workflow. No SQL, no Sharp calls.
  - Talks to: DAOs and tools, as interfaces
- **Tools**
  - Does: Do the image work: Sharp, the AI tools (Upscayl first), the Source folder, the render cache, the Results folder.
  - Talks to: The disk, the GPU
- **DAOs**
  - Does: One interface per kind of data: `DocumentDao`, `SourceDao`, `JobDao`, `WorkflowDao`. Each method is a whole operation.
  - Talks to: The database

- **Why services sit in the middle:** a service never imports Knex, Sharp or a driver, only the DAO and tool interfaces, which are defined next to the services. Changing the database means writing new DAO classes; the services, API and tests of the rules do not change.
- **Several databases:** the Postgres DAOs (`src/server/dao/postgres/`) are the implementation, and the in-memory fakes implement the same interfaces for the service tests. Another database would be another set of DAO classes that passes the same contract suite, chosen in the composition file that builds every service. No service knows which database it uses.
- **Tests:** services are tested against in-memory fakes of the DAOs and tools, so the rules are checked without a database, a GPU or Sharp.
- **Better Auth:** it owns its own tables and has its own database adapter, so it sits beside the DAOs, not behind them. Changing database also means changing its adapter, one line in its config.
- **No singletons:** every service, DAO and tool is an object built in the composition file (`src/server/composition.ts`) and passed in; the composition also builds the `Scheduler`, the web server's worker pool and the daily cleanup (`runMaintenance`).

**Middleware.** Everything that applies to many endpoints is middleware, run before the handler (`src/server/api/api-server.ts`), so handlers never repeat it and an endpoint cannot forget it. Every endpoint needs a User unless its contract says that anyone may ask.

- **Session**
  - Does: Asks Better Auth who is calling; rejects the request with 401 when nobody is signed in. This is the only place the app talks to Better Auth for a request.
  - Adds to context: `actor` (the User)
- **CSRF**
  - Does: Checks the origin and token on every request that changes data.
- **Rate limit**
  - Does: Limits requests per User and per address; stricter on upload and on queueing a job.
- **Sanitise**
  - Does: Reads the body, search params and path params, so handlers read them from their context; the services check them (decision 12 of the [API design](api-design.md)).
  - Adds to context: `body`, `query`, `params`
- **Upload guard**
  - Does: On upload routes only: checks the content type and magic number, the size limit, and gives the upload a random stored name.
  - Adds to context: the checked upload
- **Errors**
  - Does: Wraps the chain: turns every thrown error into a plain-words response (`errorResponse()`), logs it with context, and never exposes a stack trace in production.
- **Request log**
  - Does: Logs method, route, User id and duration for monitoring.

- **Who may touch which Document is not middleware.** It depends on the data, and jobs run with no request at all. The middleware only establishes the `actor`; every service method takes the `actor` and checks ownership itself, so the rule holds for a request, a queued job and a workflow run alike, and a handler cannot skip it.
- **Why the split:** middleware answers "who are you and is this request well formed", which needs no data; services answer "may you do this to this thing", which does.

**The CLI.** Everything the website does can also be done from the `lemonify` CLI, so agents, scripts and people in a terminal use the same system. A workflow run is started and followed from the CLI, and the website is one more caller of the same services. The CLI and the website API are two front doors onto the services, never separate implementations.

The CLI always runs on the machine that holds the data. On a deployed server, a person or agent signs in to that machine and runs it there; on a developer's machine, that machine is the server. There is no CLI-to-server network connection, so a command needs no key. An app or script on another machine uses the website's API with an API key instead ([authentication](authentication.md#api-keys)).

- **How it runs**: A CLI command builds the same services from the composition file as the server does and calls them in its own process. It needs no running server and no credential: whoever has a shell on the machine can already read the database settings in `.env`. When a web server is running, the Jobs a command queues are done by the server's worker processes (see "Jobs and workers").
- **Ownership**: The CLI acts as an existing User, the `actor` every service checks. `--user <name>` picks one who signed up on the website; with no `--user` it uses the only User, and with no Users at all it creates one local User on first use (through Better Auth's sign-up with a random password that is never stored or shown, so no one can sign in as that User on the website). With several Users and no `--user` it refuses. The CLI has no account of its own and is not a way around ownership.
- **Shared queue**: The queue is the `jobs` table, so the server and any CLI process on the machine feed and drain the same queue. A worker claims a Job with one atomic update, so two processes never take the same Job, and fairness is worked out from the table, not from one process's memory.
- **Concurrent writers**: Every process has its own Postgres pool, and writes are short transactions through the DAOs. A DAO method that reads a row and then writes the next value takes the row with `FOR UPDATE`, and every connection sets `lock_timeout` and `statement_timeout`, so a wait for another process ends in a conflict or a clear error, never a frozen process (see [architecture](architecture.md)).
- **Engine commands**: The existing stateless commands (`lemonify sharp`, `upscale`, and the rest, each a JSON job in and JSON out) stay as they are. They are the tools layer: workers run Sharp and the AI tools through them, and agents can still call them directly on any image with no database or sign-in.
- **Output**: Every command prints JSON and reports errors as JSON, so agents can parse it; `--follow` streams a Job's progress.

**Jobs and workers.** All slow work is a Job, and a Job is a row in the database, so it survives a restart and can be listed, cancelled and shown with progress.

- **Job kinds**: Render (a preview or thumbnails), an AI Step, export, and a workflow run, which is split into one Job per Source.
- **Worker pools**: A CPU pool for Sharp work and a GPU pool for AI tools. The web server runs no Job itself: it starts one worker process per CPU slot, each running one Job at a time, and the GPU worker processes (1 per GPU) only while AI Jobs are waiting or running. A Job waits for a free worker of its own pool, so a long AI Step never blocks a preview. A CLI command does its own Jobs only when no web server is running. See [architecture](architecture.md).
- **Fairness**: Waiting Jobs are grouped by what they belong to: a Document, or a workflow run. The scheduler serves each group in turn, and no group may hold more than a set share of a pool's slots, so one Document or one workflow cannot hog it. A per-User limit on waiting Jobs stops a flood.
- **Priority**: Interactive work (a preview the User is looking at) goes before background work (a workflow run), within the fairness rule. Picture indexing (search, captions, text reading), which the app queues by itself after an upload and nobody waits on, goes after workflow runs, so a large upload does not hold them back.
- **Latest wins**: A new preview for a Document replaces its waiting one, and cancels its running one, so the queue never fills with stale previews. `RenderService` cancels the older-revision Jobs, and a handler that finds the Document's revision changed throws `StaleJobError`.
- **Cancel**: A waiting Job is dropped; a running AI tool is stopped through its process group, and a render already inside Sharp, which cannot be stopped part way, finishes first. A Job asked to cancel ends as `cancelled` even if it finished meanwhile, keeps any Result it made, and queues no following Jobs. Progress is read by polling.
- **Restart**: Jobs left running by a process that is gone (a worker that stopped, a server or command that was killed) are marked failed with a plain-words reason, and waiting Jobs continue. Renders are a cache, so a lost Render is simply queued again.

**Batching.** A Pipeline is cut into segments at each AI Step.

- **Sharp segments:** the consecutive Sharp Steps between two AI Steps run as one Sharp pipeline (one decode, all the operations, one encode), as `planPipeline` already does for one render. A render Job covers a whole segment, never one Step at a time.
- **AI segments:** images in a workflow run that go through the same AI tool with the same model and settings (the tool's `batchKey`) are run together when its engine takes a batch (Upscayl's CLI takes a folder). The model loads once instead of once per image, and progress is still reported per image. A batch has a size cap so a failed or cancelled batch loses little. A GPU worker waits a 300 ms batch window after claiming an AI Job for companions to arrive before it starts.
- **Order:** a Document's segments run in order, because each needs the result of the one before it. Different Documents, and different Sources in a workflow run, run independently.

**Settled when building:** the pool sizes, the group share and the Upscayl batch cap are configuration with the defaults in "Configuration"; they are tuned against real use, not designed.

## Data model

One Postgres database (the `POSTGRES_` settings; the tables live in `POSTGRES_SCHEMA`), changed only through Knex migrations. Better Auth's own tables (`user`, `session`, `account`, `verification`) are created by the same migration history; the `owner_id` columns below refer to its `user.id`. Ids are UUIDs. Times are `timestamptz`, read as UTC ISO strings. JSON columns are `jsonb`, each validated by the Zod schema that is the source of truth for its shape, and a row that fails its schema is reported as unreadable, never converted. Flags are `boolean`.

- **`sources`**
  - Columns: `id`, `owner_id`, `content_hash`, `file_name`, `media_type`, `bytes`, `width`, `height`, `created_at`
  - Notes: Unique on (`owner_id`, `content_hash`), so one User uploading the same image twice gets the same Source. The bytes are one file in the R2 bucket, `sources/<content_hash>`, shared by every row with that hash. Never updated.
- **`documents`**
  - Columns: `id`, `owner_id`, `source_id`, `name`, `pipeline` (JSON), `revision`, `history_cursor`, `created_at`, `updated_at`
  - Notes: `pipeline` is the current Pipeline and is the truth; Edit history is only for undo and redo. `revision` rises by one on every change and is how two tabs avoid overwriting each other (see "Edit history patches").
- **`document_operands`**
  - Columns: `document_id`, `source_id`
  - Notes: Every Source a Step uses as a second image (boolean, join channel, composite layers). Kept in step with `pipeline` by `DocumentDao`, in the same transaction, so a Source in use can be found without reading every Pipeline.
- **`history_entries`**
  - Columns: `document_id`, `position`, `patch` (JSON), `created_at`
  - Notes: Primary key (`document_id`, `position`). Holds at most 100 rows per Document; the oldest is deleted first. Deleted with its Document.
- **`workflows`**
  - Columns: `id`, `owner_id`, `name`, `definition` (JSON: the pipeline, the input Source ids and the Output settings), `revision`, `history_cursor`, `created_at`, `updated_at`
  - Notes: Replaces `.data/workflows/*.json`. `inputs` lists Source ids, not paths.
- **`workflow_operands`**
  - Columns: `workflow_id`, `source_id`
  - Notes: Every Source a Workflow's current definition uses: its input images and the images its pipeline draws, at any depth (`workflowSourceIds`). Kept in step with `definition` by `WorkflowDao`, in the same transaction, as `document_operands` is for Documents. `source_id` is `ON DELETE RESTRICT`, so a Source a Workflow uses cannot be deleted, and a definition naming a deleted Source is refused, whichever of the two happens first. Past runs keep their own copy and are not linked.
- **`workflow_history`**
  - Columns: `workflow_id`, `position`, `patch` (JSON), `created_at`
  - Notes: The Edit history of a Workflow, exactly as `history_entries` is a Document's; a patch is a `forward` and an `inverse` `WorkflowChange`.
- **`workflow_runs`**
  - Columns: `id`, `workflow_id`, `owner_id`, `definition` (JSON, with the canvas size the run draws on), `state`, `created_at`, `finished_at`
  - Notes: One row per start of a Workflow. `state` is derived from its Jobs and stored so it can be listed. A run keeps a copy of the `definition` it started with (`definition` column), so editing the Workflow mid-run does not change the run.
- **`jobs`**
  - Columns: `id`, `kind`, `owner_id`, `pool`, `priority`, `group_key`, `document_id`, `workflow_run_id`, `state`, `progress`, `payload` (JSON), `result` (JSON), `error`, `claimed_by`, `created_at`, `started_at`, `finished_at`
  - Notes: `group_key` is the Document id or the workflow run id, whichever the Job belongs to, and is what fairness groups by. `claimed_by` is the process (server or CLI) running it. `payload` and `result` are validated per `kind`.

**Sources and the disk.** A Source row is the User's claim on the bytes. The file is written by `SourceStore` to a temporary name, checked, then stored in the R2 bucket as `sources/<content_hash>` (an existing file with that hash is kept). Deleting a Source is refused while a Document uses it as its Source or as an operand (`document_operands`), or a Workflow's current definition uses it (`workflow_operands`); `SourceService` names those Documents and Workflows in the refusal; otherwise the row is deleted, and the file is removed after the transaction commits only when no other row has the same `content_hash`. Deleting a Document removes its Edit history and operands, never its Source.

The `results` table is described under "AI tools and Results". Job rows never own an image.

**Job states.**

- **`waiting`**
  - Meaning: Queued; no worker has it.
  - Leaves to: `running` (a worker claims it), `cancelled`
- **`running`**
  - Meaning: A worker holds it; `claimed_by` says which process, `progress` is 0 to 1.
  - Leaves to: `done`, `failed`, `cancelled`
- **`done`**
  - Meaning: Finished; `result` says what it made (a Render key for a preview or thumbnail, a Result id for everything else).
  - Leaves to: Nothing.
- **`failed`**
  - Meaning: Stopped with a plain-words `error`. A Job found `running` at startup becomes `failed` with a reason that says the server restarted.
  - Leaves to: Nothing; a new Job is queued to try again.
- **`cancelled`**
  - Meaning: Dropped while waiting, or stopped while running through its process group; a running Job asked to cancel ends here even if it finished, with its Result kept.
  - Leaves to: Nothing.

A worker claims a Job with one atomic update (`waiting` to `running`, setting `claimed_by`, only where the state is still `waiting`), so two processes never take the same Job. Finished Jobs are kept for 30 days and then deleted. Only the row goes: the image it made is a Render (cache) or a Result (kept) and follows its own rules, so deleting a Job loses no image. A workflow run is not swept: it is kept until the User deletes it (`workflow run delete`), and its Results go with it.

**Job kinds and payloads.**

- **`preview`**
  - Pool: CPU
  - Payload: `documentId`, `revision`, display width
  - Result: Render key of the preview
- **`thumbnail`**
  - Pool: CPU
  - Payload: `documentId`, `revision`, the Step ids to show
  - Result: One Render key per Step
- **`ai-step`**
  - Pool: GPU
  - Payload: `documentId`, `revision`, `stepId`, `toolId`
  - Result: Result id of the AI Step's image
- **`export`**
  - Pool: CPU
  - Payload: `documentId`, `revision`, export settings
  - Result: Result id of the full-size image to deliver
- **`run-item`**
  - Pool: CPU or GPU, per segment
  - Payload: `workflowRunId`, one Source id, the segment index, the previous segment's work image
  - Result: Result ids (empty until the last segment)

A `revision` in the payload pins the Job to one state of the Document, so a Job never renders a Pipeline the User has already moved on from; if the Document's revision is newer when the Job starts, the Job is cancelled as stale, which is how "latest wins" is enforced.

## Edit history patches

A Workflow is edited with every change a Document takes and three more: `set-inputs` (the whole list of input images), `set-output` (the Output settings) and `replace` (the whole definition, for a workflow written at once, as `workflow update` does). `planWorkflowChange` returns the new definition and the patch, or nothing when the change leaves it as it was; `WorkflowService.change`, `undo` and `redo` check the revision, keep at most 100 entries and announce `workflow.updated`. A rename is not an edit and has no entry.

Each change to a Pipeline is one `history_entries` row (a Workflow's are `workflow_history` rows, the same in every field) holding a reversible patch: the change and what is needed to undo it. A patch is a Zod discriminated union on `type`.

| `type`        | Forward data                      | Undo data                            |
| ------------- | --------------------------------- | ------------------------------------ |
| `add-step`    | `step`, `index`                   | none (undo removes `step.id`)        |
| `remove-step` | `stepId`                          | the removed `step` and its `index`   |
| `move-step`   | `stepId`, `to`                    | `from`                               |
| `set-options` | `stepId`, `options` or `settings` | the previous `options` or `settings` |
| `set-enabled` | `stepId`, `enabled`               | the previous `enabled`               |

`history_cursor` on the Document counts the entries that are currently applied. Undo applies the undo data of the entry at `cursor - 1` and lowers the cursor; redo applies the forward data of the entry at `cursor` and raises it. A new change deletes the entries at and above the cursor (the undone ones), inserts one at the cursor, and raises it; when there are more than 100 entries the oldest is deleted. Because `documents.pipeline` always holds the current state, dropping old entries loses nothing but the ability to undo that far. Every change, undo and redo is one transaction that writes `pipeline`, `document_operands`, the entry, the cursor and `revision` together.

**Revisions.** Every change request carries the `revision` the client last saw. If it differs from the stored one the service refuses with a conflict, and the client reloads the Document and shows what changed; nothing is merged silently. This is what makes two tabs and two devices safe.

## AI tools and Results

**AI tools.** An AI tool is a Step that runs a model, on the GPU by default. Upscale is the first. Others are expected after this plan is built (background removal, sky selection, portrait focus and similar small image-processing models), so the plan makes room for them without designing them. A Step is `{ kind: 'sharp', op, options }` or `{ kind: 'ai', tool, settings }`, and `tool` names an entry in the AI tool registry.

- **`id`, `label`**: The tool's id (stored in Steps) and its name in the Tools panel's AI group.
- **`settings`**: The Zod schema for the tool's settings. The Pipeline schema, the options form and the CLI all derive from it, so a tool's settings are written once.
- **`engine`**: Which `AiEngine` adapter runs it, and its models.
- **`pool`**: `gpu` unless the tool says otherwise.
- **`batchKey`**: A function of the settings that says which images can run in one batch, so batching works the same for every tool.
- **`output`**: `image` today. Reserved for tools whose output is not a finished image (a mask).

Adding a tool means one registry entry and one engine adapter. Services, the queue, the cache, the DAOs, the middleware, Edit history, the routes and the database do not change, because Step settings are JSON validated by the registry's schema, and the Tools panel, the options form and the CLI list the registry. How a mask feeds a later Step (sky selection, portrait focus) is settled when the first such tool is designed; `output` is the room left for it.

**Renders and Results.** Two kinds of stored image, with different rules, so the 2 GB limit can never cost the User work:

- **Render**
  - What it is: A preview, a thumbnail, or a Sharp intermediate. Cheap to recompute.
  - Stored in: `renders/<kind>/<key>` in the R2 bucket
  - Removed: By the cache's own 2 GB least-recently-used rule, at any time. Rebuilt on demand with no User action.
- **Result**
  - What it is: An image that cost real work or that the User asked for: an AI Step's output, an Export, a workflow run's output.
  - Stored in: `results/<key>` in the R2 bucket
  - Removed: Only when the User deletes it, deletes its Document or workflow run, or clears unused Results. Never evicted.

The `results` table holds `id`, `owner_id`, `kind` (`ai-step`, `export`, `run-item`), `key` (the same content hash used for Render keys), `document_id`, `step_id`, `workflow_run_id` (each nullable), `file_name`, `media_type`, `bytes` and `created_at`. As with Sources, one file serves every row with the same `key`, and the file is removed after the transaction commits only when no row is left for that key.

- **Out of date** for an AI Step now means "no Result exists for the key of this Step", as it meant "no Render" before; the planner starts from the last AI Step that has a Result.
- **Superseded Results stay.** Changing a Step's settings makes a new key and leaves the old Result, because undo can bring it back. `RenderService.clearUnusedResults(actor, documentId)` deletes the AI Step Results the Document's current Pipeline does not use (exports are deliveries and are never touched); undo then needs a rerun for those.
- **Deleting a Document** deletes its Results after the User confirms, and the confirmation says how many and how large they are. The Source is never deleted.
- **Quota.** `MAX_RESULT_BYTES_PER_USER` limits what a User keeps. Queueing a Job that would exceed it raises `LimitError` with a message that points at clearing unused Results. This replaces the cache cap as the storage limit for work the User cares about.
- **Export** writes a Result. The web downloads it and the CLI copies it to `--out`. The Result stays after either, so a download that fails can be repeated.

## Interfaces

Everything is defined next to the services as TypeScript interfaces; a DAO or tool method is a whole operation, and a service method takes the `actor` (the User) first and checks ownership before anything else.

- **`SourceService`**: `upload(actor, stream, fileName)`, `list`, `get`, `open` (a read stream for serving), `delete`
- **`DocumentService`**: `create(actor, sourceId, name)`, `list`, `get`, `rename`, `delete`, `change(actor, id, revision, change)` (add, remove, move, set options, set enabled), `undo`, `redo`
- **`RenderService`**: `requestPreview(actor, documentId)`, `requestThumbnails`, `requestAiStep`, `requestExport`, `fetch` (a read stream of a finished Render), `clearUnusedResults`. Each `request` queues a Job and returns it; none renders inline
- **`ResultService`**: `list(actor, filter)`, `get`, `open` (a read stream for download), `delete`, `usedBytes`
- **`JobService`**: `get`, `list`, `cancel`, `follow` (progress events for the CLI and, polled, the web)
- **`WorkflowService`**: `create`, `update(actor, id, revision, changes)`, `list`, `get`, `delete`, `run(actor, id)` (queues one Job per Source), `getRun`, `listRuns`, `cancelRun`, `deleteRun`, `runOutputs`
- **`UserService`**: `list`, `findByName`, `ensureLocalUser`. Used only by the CLI. Sign-up and sign-in on the website are Better Auth's, behind the Session middleware
- **`Scheduler`**: Not called by the API. Picks the next Job by pool, priority and fairness and starts it; run by each worker process, and by a CLI command when no web server is running. The web server's has no slots: it only fails the Jobs of processes that are gone

- **`SourceDao`**: `insert` (finds the existing row for the same owner and hash), `findById`, `listByOwner`, `delete` (a `ConflictError` while a Document or Workflow links the Source), `countByHash`
- **`DocumentDao`**: `insert`, `findById`, `listByOwner`, `delete`, `applyChange(id, expectedRevision, patch)` (one transaction as described above, conflict when the revision differs), `undo`, `redo`, `listBySource`
- **`JobDao`**: `enqueue`, `claimNext(pool, claimedBy, rules)` (the atomic claim), `setProgress`, `finish`, `cancel`, `failRunning(claimedBy)` (at startup), `cancelStale(documentId, revision)`, `list`, `deleteOlderThan`
- **`ResultDao`**: `insert`, `findById`, `findByKey(ownerId, key)`, `listByOwner`, `delete`, `countByKey`, `sumBytes(ownerId)`, `listUnusedForDocument`
- **`WorkflowDao`**: `insert`, `findById`, `listByOwner`, `update(id, expectedRevision, definition)`, `delete`, `insertRun`, `findRun`, `updateRunState`
- **`SourceStore` (tool)**: `put(stream)` returns the content hash, size and detected type; `open(hash)`; `remove(hash)`
- **`ImageEngine` (tool)**: `describe(path)`, `render(sourcePath, steps, output)` for a Sharp segment, with the same behaviour as today's `planPipeline` and `renderPreview`
- **`AiEngine` (tool)**: `run(toolId, requests, onProgress)` for one or more images that share a tool, model and settings, returning a handle that can be cancelled; `listModels(toolId)`. One adapter per AI tool family; Upscayl is the first
- **`ResultStore` (tool)**: `put(file)` stores a finished file in the R2 bucket as `results/<key>`; `open(key)`; `remove(key)`. No eviction
- **`RenderStore` (tool)**: The render cache as it is today, for previews, thumbnails and Sharp intermediates only: `find(key)`, `put(key, file)`, `open(key)`, with its 2 GB least-recently-used rule

## Errors

Services throw custom error classes; the Errors middleware and the CLI each turn them into their own output, so a rule is written once.

| Error               | Raised when                                                     | Web status              | CLI exit code |
| ------------------- | --------------------------------------------------------------- | ----------------------- | ------------- |
| `ValidationError`   | An input fails its schema, or an upload fails the upload guard. | 422                     | 2             |
| `NotFoundError`     | The thing does not exist, **or belongs to another User**.       | 404                     | 3             |
| `ConflictError`     | The revision differs, or a Source is still in use.              | 409                     | 4             |
| `LimitError`        | A rate, size, quota or waiting-Jobs limit is reached.           | 429                     | 5             |
| `UnauthorizedError` | Nobody is signed in (Session middleware only).                  | 401                     | not used      |
| `JobFailedError`    | A Job the caller waited for ended `failed` or `cancelled`.      | 200 with the failed Job | 6             |
| `UnavailableError`  | The database cannot be reached when the app starts.             | 503                     | 7             |

A User asking for another User's Document or Source gets `NotFoundError`, the same as for one that does not exist, so ownership never leaks what exists. Every message is plain words and never contains a stack trace, a path or SQL; the detail goes to the log with the actor, the route or command, and the Job id.

## CLI commands

The commands are added to the existing `lemonify` launcher (`scripts/images/`). The stateless engine commands (`sharp`, `upscale`, `info`, `formats`, `models`, `schema`) stay exactly as they are. The new commands take `--user <name>` (or `LEMONIFY_USER`), print one JSON document, and report errors as JSON with the exit codes above.

- **`user list`**: Lists the Users, so `--user` can name one. Users sign up on the website; the CLI never creates one except the local User described under "Ownership".
- **`keys list`, `set`, `unset`, `reset`, `export`, `import`**: Show and change the User's key bindings, which the website's Keyboard shortcuts dialog changes through the same `KeybindingService`. See [key bindings](keybindings.md).
- **`api-key create <name> [--access read|full]`, `list`, `cancel <keyId>`**: Makes, lists and cancels the keys apps and scripts use the API with, which the website's API keys dialog does through the same `ApiKeyService`. **`api document`** prints the API as an OpenAPI document.
- **`agent list`, `approve <address> [--access read|full]`, `remove <agentId>`**: Lists, approves and removes the AI agents that may act for the User over MCP, which the website's Agents dialog and approval page do through the same `AgentAccessService`.
- **`webhook create <url> [--event <what>]…`, `list`, `remove`, `turn-on`, `test`, `deliveries <webhookId>`**: Has the User's apps told when a job or run ends, which the website's Webhooks dialog does through the same `WebhookService`. **`activity list [--sort] [--limit] [--after | --before]`**: Lists what was done with the account, as the website's Activity dialog does.
- **`source add <path>`, `source list [--sort] [--limit] [--after | --before]`, `source show <id>`, `source usage <id>`, `source delete (<id>… | --all [--search <text>] [--except <id>]…)`**: Uploads an image from disk as a Source, lists a page of Sources, prints one, lists the Documents and Workflows that use one, or deletes those nothing uses (see `docs/library-page-todo.md`).
- **`document create-each (<id>… | --all …)`, `workflow add-sources <id> (<id>… | --all …)`**: Makes a Document of each Source chosen, at most 100, or adds them to the ones a Workflow runs on.
- **`document create <sourceId> [--name]`, `list`, `show <id>`, `delete <id>`**: Creates, lists, prints (with its Pipeline) or deletes Documents.
- **`document step add|remove|move|set|enable|disable|group|ungroup <id> ...`**: Edits a Document's Pipeline through `DocumentService.change` (`add` takes `--op` and `--options`, or `--ai` and `--settings`); `document undo <id>` and `document redo <id>`.
- **`export <documentId> --out <path> [--format] [--options] [--metadata] [--width]`**: Queues an export Job, runs it here, and writes the Result to `<path>` (a file, or a folder to use its own name).
- **`workflow create|show|list|update|delete`**: Manages Workflows, validated by the same schema as the website. `list` prints a page of names and dates, searched and sorted like the sidebar's. `create` and `update` take `--sources` (ids), `--steps` (a list of `{op, options}` or `{tool, settings}`), `--output` (Output settings), `--canvas-size` (`match-input` or `fixed`), `--width`/`--height`/`--background` (the canvas) or `--pipeline` (the whole pipeline); each value is inline JSON, `@file.json` or `-` for stdin.
- **`workflow run <id> [--sources <ids> | --all [--search <text>] [--except <id>]…] [--follow] [--out <folder>] [--existing] [--manifest]`**: Queues one Job per Source (all of the workflow's, or the ones `--sources` chooses) and prints the run. With `--follow` this process does the work and waits for the run to end; with `--out` it then writes the images (`--out` needs `--follow`). `--existing` is `skip`, `overwrite` or `number` (default); `--manifest` also writes `manifest.json`.
- **`workflow results <runId> (--out <folder> [--existing] [--manifest] | --zip <file>)`**: Copies every finished image of a run to a folder, or writes them into one zip file as the website's Download all does.
- **`workflow runs [--workflow <id>] [--search] [--sort] [--limit] [--after | --before]`, `workflow cancel <runId>`, `workflow run delete <runId>`**: Lists a page of runs with state and progress, cancels a run, or deletes a run that is not running together with its Results.
- **`result list`, `result show <id>`, `result delete <id>`, `result save <id> --out <path>`, `result clear-unused <documentId>`**: Lists, shows, deletes or writes Results to disk, or clears the unused AI Step Results of a Document.
- **`job list`, `job show <id>`, `job cancel <id>`**: Lists a page of Jobs (`--state`, `--kind`, `--document`, `--run`, `--sort`, `--limit`, `--after`, `--before`), shows or cancels one.
- **`worker`**: Takes Jobs from the shared queue in this process until stopped, for doing queued work when no web server is running (the web server starts its own worker processes).

`document step add` and `workflow create` list the Sharp operations through `pnpm images sharp --help` and `pnpm images schema sharp`. A command that queues a Job and waits for it (`export`, `workflow run --follow`) leaves it to the web server's worker processes when a web server is running (its socket answers), and otherwise runs workers in its own process for the duration, using the same pools and fairness rules, so the CLI works with no server and no `worker` process. It also takes over if the web server stops while it waits. If it is stopped, its unfinished Jobs stay `waiting` in the table and are picked up by the server or a `worker` later; a Job it was running becomes `failed` at the next startup, as in "Job states".

## Configuration

Read once at startup in `src/server/config/config.ts`, validated by one Zod schema, and passed to the composition file. Nothing else reads the environment. Each setting is an environment variable named `LEMONIFY_<setting>` (`LEMONIFY_DATA_DIR`), and the Better Auth secret `LEMONIFY_AUTH_SECRET` must be at least 32 characters. The database is set by the required `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DATABASE` and `POSTGRES_SCHEMA`, read from the environment and from `.env` (the environment wins).

- **`DATA_DIR`**
  - Default: `.data`
  - Meaning: Holds `sources/`, `render-cache/`, `results/`, `work/` and `run/` (the web server's socket).
- **`DATABASE_POOL_SIZE`**
  - Default: 10
  - Meaning: The most connections the web server and each CLI command keep open; each worker process keeps 2.
- **`CPU_WORKERS`**
  - Default: one per core beyond the 4 kept for the web server (`CORES_KEPT_FOR_WEB_SERVER`), at least 1, at most 4
  - Meaning: CPU worker processes the web server starts, each running one Job at a time; a CLI command doing its own Jobs runs this many at once.
- **`GPU_WORKERS`**
  - Default: 1
  - Meaning: GPU worker processes the web server starts while there is AI work; set to the number of GPUs.
- **`GROUP_SHARE`**
  - Default: 50 (percent)
  - Meaning: The most of a pool's slots one Document or workflow run may hold while others wait.
- **`MAX_WAITING_JOBS_PER_USER`**
  - Default: 200
  - Meaning: Waiting Jobs a User may have before `LimitError`.
- **`MAX_UPLOAD_BYTES`**
  - Default: 100 MB
  - Meaning: Largest Source; larger uploads are refused before they are stored.
- **`AI_BATCH_SIZE`**
  - Default: 8
  - Meaning: Most images in one AI batch; a tool may set a lower cap.
- **`MAX_RESULT_BYTES_PER_USER`**
  - Default: 20 GB
  - Meaning: Most Result bytes a User may keep.
- **`JOB_RETENTION_DAYS`**
  - Default: 30
  - Meaning: How long finished Jobs are kept; runs are kept until deleted.
- **`RENDER_CACHE_BYTES`**
  - Default: 2 GB
  - Meaning: Size at which the least recently used Renders are removed.
- **`BASE_URL`, `TRUSTED_ORIGINS`**
  - Default: `http://localhost:<PORT>`, none
  - Meaning: The site's origin, `https://` or on `localhost`, and any further origins the CSRF check accepts.
- **Auth secret**
  - Default: created on first use
  - Meaning: `LEMONIFY_AUTH_SECRET`; when unset, one is made in `DATA_DIR/auth-secret` (owner-read only).

These defaults are starting points to tune from measured use; changing one needs no design change.

## Technical decisions

Facts checked before building, and decisions that close the questions they raised. "Checked" says how: read from the Better Auth documentation, run in this repository, or decided.

- **CLI imports**
  - Decision: The CLI loads the existing TypeScript through a small resolve hook (`scripts/images/register-alias.ts`, mapping `@/` to `src/`) and Node's `--experimental-transform-types` (the code has 12 `enum`s, which plain type stripping rejects). Services may not import React, TanStack or `server-only`. No code is moved.
  - Checked: Run: the Pipeline schema loads under Node 24.0.0 with both. Plain type stripping fails on the `enum`s.
- **Migrations**
  - Decision: Knex runs a `migrationSource` that lists statically imported modules from `migrations/`, with no directory scan, so the same migrations run under Vite, Vitest and the CLI.
  - Checked: Decided; the slice 1 tests run them.
- **Better Auth and the database**
  - Decision: Better Auth gets its own `pg` pool on the `POSTGRES_` settings, and Knex another.
  - Checked: Better Auth takes a `pg` `Pool` (Kysely underneath). Sharing one pool with Knex is not documented, so not done.
- **Better Auth schema**
  - Decision: `auth generate` writes SQL for its Kysely adapter. That SQL is committed as a Knex migration, and `auth check schema` runs in the slice 2 tests.
  - Checked: Documentation.
- **Session**
  - Decision: The Session middleware calls `auth.api.getSession({ headers })`. `src/routes/api/auth/$.ts` forwards GET and POST to `auth.handler`, and `tanstackStartCookies` is the last plugin.
  - Checked: Better Auth's TanStack Start guide, which has no middleware example; the middleware is ours.
- **CSRF**
  - Decision: Better Auth checks the origin only on requests that reach `auth.handler`; direct `auth.api` calls skip it. Our CSRF middleware therefore covers every route of ours that changes data, using the same `trustedOrigins`.
  - Checked: Better Auth security documentation.
- **Email and password recovery**
  - Decision: Built since: with Resend configured, a new account confirms its address and a forgotten password is reset by email; without it, neither is offered ([authentication](authentication.md)). The rest of authentication is in the [launch readiness to-do](launch-readiness-todo.md).
  - Checked: User decision.
- **Local CLI User**
  - Decision: `ensureLocalUser` signs up through `auth.api.signUpEmail` with a reserved address (`local@lemonify.invalid`) and a random password that is discarded.
  - Checked: Uses only the documented sign-up call.
- **Rate limiting**
  - Decision: Our limits cover `/api/auth` too, in its route handler, since Better Auth's own limiter is off outside production and cannot see the client address behind a proxy ([authentication](authentication.md)). Ours are kept in Valkey, each a burst and then a steady rate, with one more for the work a person's requests cause ([API design](api-design.md)). Loading pictures, their tiles and LUTs has a limit of its own (`picture`, a burst of 3,000 and 50 a second), apart from the burst of 300 and 5 a second for everything a person does, so a screen full of tiles cannot block an action. The per-User waiting-Jobs cap in the database is the limit that holds across processes. The CLI is not rate-limited, because shell access is already trust.
  - Checked: Decided.
- **One web server process**
  - Decision: One web server process per data folder (its socket refuses a second). Several servers, each with its own data folder, can share the database, Valkey and an R2 bucket ([architecture](architecture.md#several-servers)); it is launched on one (decisions 24, 25 and 28 of the [API design](api-design.md)). Jobs run in its worker processes, not in it.
  - Checked: Decided.
- **Workflow results on the web**
  - Decision: Each Result of a run has its own download, and Download all gives the run's finished images as one zip (`GET /api/v1/runs/<id>/file`, the same zip `workflow results --zip` writes).
  - Checked: Decided.
- **Configuration defaults**
  - Decision: The numbers in "Configuration" are the decided defaults, changed only from measured use.
  - Checked: Decided.

## Build decisions

Settled while building; they refine the sections above, which they replace where they differ.

- **Order**: The back end is built first (Documents, Results, Jobs, Workflows, CLI), then the editor is moved onto it in one change, so the user interface is rewritten once against the final services. The old registry, edit files and native dialogs are removed in that change.
- **CSRF**: Start's own `createCsrfMiddleware` runs on every request that changes data, as a global request middleware, with the trusted origins from the configuration. There is no separate token: Fetch Metadata, the Origin header and `SameSite` cookies cover browsers.
- **Errors**: The API turns every error into its one shape, so an endpoint cannot leak one. A test fails when a server function or another API route is added.
- **Changes**: The editor sends one `DocumentChange` at a time (`add-step`, `remove-step`, `move-step`, `set-options`, `set-settings`, `set-enabled`), never a whole Pipeline. The client and the server apply it with the same function.
- **Edit history patches**: An entry stores the forward change and its inverse change. Undo applies the inverse of the entry below the cursor and redo applies the forward change of the entry at the cursor. `history_cursor` is the position the next change takes, and positions never shift, so trimming the oldest entries moves nothing.
- **Source files**: Deleting a Source removes only its row. Files with no row are removed by a sweep (startup and daily) once older than a grace period, which closes the race between a delete and an upload of the same image. An upload writes its row before keeping the file.
- **Job claiming**: The DAO offers primitives (`listWaiting`, `countRunningByGroup`, `claim` as one atomic update), and a pure `pickNextJob` holds the fairness rule and is tested alone.
- **Job liveness**: `claimed_by` names the process and its start time. Running Jobs are failed when their process is gone, checked at startup and every minute by every scheduler, and at once by the web server's pool when one of its workers stops, so a server start does not kill Jobs a CLI process is running. Cancelling a running Job sets `cancel_requested`; its worker polls and stops it.
- **Job completion**: Finishing a Job and enqueueing the Jobs that follow it are one transaction, so a crash cannot lose a workflow run's next segment.
- **Run retention**: A run is kept until the User deletes it, because its Results cascade-delete with it; only Jobs are swept at `JOB_RETENTION_DAYS`. Work images live in `.data/work/run-<id>` and are removed when the run ends, and the daily cleanup removes work folders older than a day.
- **Workflow runs**: A run is one Job per Source per segment. A segment is the Sharp steps between AI steps, or one AI step, and the last segment also encodes the output. Intermediate images are work files that are removed when the run ends. A GPU worker that claims an AI Job also claims waiting Jobs with the same `batchKey`, up to `AI_BATCH_SIZE`, and runs them as one batch.
- **Output settings**: A Workflow's Output keeps format, format options, metadata, widths and suffix. The folder, the "existing files" policy and the manifest are choices for writing a run to disk, so they are flags of the CLI's `workflow run` and `workflow results`, not saved settings: the website has no server path to write to.
- **Serving images**: A Source is served at `/api/v1/images/<id>/file` and a Render at `/api/v1/documents/<id>/renders/<kind>/<key>` (`kind` is `preview` or `thumbnail`), both after the ownership check. A Result is served at `/api/v1/results/<id>/file`, as a download.
- **Upload**: The body of `POST /api/v1/images` is the image bytes, with `Content-Type` and `X-File-Name` headers; there is no multipart parsing. The guard checks the declared type against the magic number, the size and the rate, and the service then decodes the file to learn what it really is.

## Testing

Each layer is tested at its own level, and a slice is not done without its tests (written first).

- **Services:** against in-memory fakes of the DAOs and tools. Every ownership rule, every error in "Errors", and every History case (add, remove, move, set, enable, undo, redo, a new change after an undo, the 100-entry cap, a revision conflict) is a test.
- **DAOs:** one shared contract test suite, run against every implementation (the in-memory fake and Postgres), so a new database is accepted when it passes the same suite. Postgres tests each use a database of their own, copied from a template the real migrations built.
- **Scheduler and queue:** against a fake clock and fake engines: fairness between two Documents, a workflow run that cannot starve a preview, priority, latest wins, cancel, the restart rule, and two claimants taking different Jobs.
- **Middleware:** each on its own, then the full chain on one route: unauthenticated is 401, a missing CSRF token is rejected, a bad body is 422, an oversized upload is refused before storage, and no response contains a stack trace.
- **CLI:** each command through the real dispatcher with the composition built on in-memory fakes; the JSON output and exit code are asserted.
- **Browser:** each part of the user interface has component tests, and the Playwright specs in `e2e/` (see `e2e/README.md`) drive the production build in Chromium against a server, database and data folder of their own: uploads, dragging, polling, downloads, live updates between tabs and from the CLI, and the file routes over HTTP. They need Postgres, so they run with `pnpm e2e` outside Claude's sandbox. What no test reaches is listed in "Not checked by the tests".

## Build order for the rewrite

All five slices are built. The phase after them, launch readiness, is listed in the [launch readiness to-do](launch-readiness-todo.md). Each slice shipped complete: when it replaces something, the old code, tests, stored-data handling and documentation go in the same change (production bar), and the "Built" section, README and glossary are updated in that change. A slice that only adds a layer (1, 2, 5) leaves nothing legacy behind. The order puts the layers a later slice stands on first, and the replacement of the editor's storage in a single slice (3) rather than half-migrating it.

- **1. Foundation**
  - Adds: `knex` and `better-sqlite3` (the user runs `pnpm add`), `src/config`, the database setup (WAL), the migration runner and migrations for every table in "Data model", the composition file, the error classes, the shared DAO contract test harness, the CLI loader (`scripts/images/register-alias.ts` and the `--experimental-transform-types` flag in `pnpm images` and the `lemonify` launcher), and a smoke test that the composition file loads under plain Node. (SQLite has since been replaced by Postgres; see [architecture](architecture.md).)
  - Replaces (removed in the same change): Nothing.
  - Done when: Migrations run on an in-memory database and on a file; the config schema rejects bad values; the composition file builds with fakes; `pnpm build` and the CLI both load the database module.
- **2. Users and the middleware**
  - Adds: Better Auth with its generated migration, the `/api/auth/$` route, the `tanstackStartCookies` plugin, the Session, CSRF, Rate limit, Sanitise, Errors and Request log middleware, the sign-in and sign-up pages, `UserService`, and `user list`. Every existing route and server function is moved under the chain.
  - Replaces (removed in the same change): Unauthenticated access to every existing route; the ad hoc `try/catch` response shaping in server functions that `Errors` now does.
  - Done when: A signed-out request gets 401, a signed-in one reaches its handler with `actor`, and the middleware tests in "Testing" pass.
- **3. Sources and Documents**
  - Adds: `SourceStore`, `SourceDao`, `DocumentDao`, `SourceService`, `DocumentService`, the Upload guard, Edit history patches with revisions, upload and download routes, `/documents/$id`, Open image, Export as a download, image operands as Sources, and the user's Document list loaded by every tab. The CLI `source`, `document` and `export` commands, which are thin over the same services.
  - Replaces (removed in the same change): `OpenedFileRegistry`, the native open and save dialogs and `native-file-dialog.ts` as far as the editor is concerned, `FileEditsRepository`, `.data/file-edits`, the path-hash keys, the `/files/$id` routes and `OpenedFile`, snapshot History, and path-based render keys (Render keys now use the Source's content hash).
  - Done when: The editor opens an uploaded image by `/documents/<id>` in two browsers at once; undo, redo and a revision conflict work across them; ownership tests pass; the old code and data handling are gone.
- **4. Jobs and workers**
  - Adds: `JobDao`, `Scheduler`, the CPU and GPU pools, fairness, priority, latest wins, cancel, restart handling, Sharp segment batching, `RenderService` and `JobService`, progress by polling, the AI tool registry and `AiEngine` with Upscale as its first tool, Results (`ResultDao`, `ResultStore`, `ResultService`, the quota) and the `job`, `worker` and `result` CLI commands.
  - Replaces (removed in the same change): Inline rendering in the render functions, `UpscaleJobs` and its in-memory jobs, the `upscale` Step kind (now `ai` with a `tool`) in the Pipeline and workflow schemas (saved workflows with an upscale node become unreadable, with no migration), upscale results stored in the render cache, and the client-only latest-wins in `preview-client.ts` as the rule (the client only ignores answers to superseded requests).
  - Done when: The scheduler tests in "Testing" pass; a preview never waits behind an AI Step; an AI Step's Result and an export survive cache eviction; a restart marks running Jobs failed and resumes waiting ones.
- **5. Workflows**
  - Adds: `WorkflowDao` and `WorkflowService`, `workflows` and `workflow_runs` tables in use, running a Workflow (one Job per Source, AI batching by `batchKey`, outputs stored as Results), the Input node choosing Sources, and `workflow` CLI commands with `--follow`.
  - Replaces (removed in the same change): `workflow-repository.ts` and `.data/workflows`, the native input-file and output-folder pickers (`pick-input-files.ts`, `pick-output-folder.ts`) and with them `native-file-dialog.ts`, and the "stored but nothing runs" state of the Input and Output settings.
  - Done when: A Workflow runs over several Sources from the CLI and the website, fairly beside an open Document, with progress; the web lists each run's Results to download.

**Order reasons.** Slice 2 comes before 3 because Documents need an owner. Slice 3 comes before 4 because Jobs refer to Documents and Sources. Slice 4 comes before 5 because a workflow run is only Jobs. Slice 3 is the largest; it is built in this order inside one change set: stores and DAOs, services, middleware wiring, routes, user interface, then removal of the old code.

## Production bar

Every step is built to its final form. There is no backwards compatibility, no temporary or transitional code, and no legacy code kept alongside the new. When a step replaces something, the old code, its tests, its stored data handling and its documentation are removed in the same change.

- No fallbacks, shims, feature flags, stubs, placeholder UI or "for now" paths. A step ships only the behaviour it fully implements, with every state handled (loading, empty, failed, cancelled, stale) and every failure shown in plain words.
- No migration or compatibility for earlier saved formats. Saved data that no longer matches its schema is reported as unreadable (as a DAO does for a row that fails its schema), never converted.
- Strict TypeScript, schemas as the source of truth, tests written first and kept, accessible and keyboard-operable UI, and nothing that can overwrite saved edits after a failed load.
- A step is done only when `vitest run` exits 0, `tsc --noEmit` and `biome check .` are clean, and this file's "Built" section describes it.

## Goal

Each open Document is a Source plus an ordered **Pipeline of Steps** (Sharp tools and AI tools, Upscale first). The editor shows the result of running the Source through the Pipeline. Steps can be added, edited, reordered, turned off and deleted. A workflow stores the same Pipeline (`src/features/pipeline/pipeline.ts`), so a Document's Pipeline can later be saved as a workflow and a workflow added to a Document.

This replaced the "version per Apply" model, which has been removed. An AI Step's Job, its progress and Cancel are part of the Pipeline.

## Decisions

- **Model**: A Pipeline per Document, not a history of rendered versions. Never overwrite the Source.
- **Sidebar**: Each open Document is collapsible; expanded, it lists its Steps in order. Drag to reorder, delete, switch a Step off. Selecting a Step opens its options in the Tools panel.
- **Tools panel**: Strip keeps three things: Tools (searchable, grouped browser that adds a Step after the selected Step), the selected Step's options, and Export. Export stays separate: it is the output end, not an edit.
- **Which tools**: All Sharp tools except the Output group (23 ops: formats, metadata, tiles, timeout), which Export covers. 39 tools: Geometry (10), Filters (18), Colour (10), plus AI Upscale. None dropped. Resizing is the Resize tool in Geometry; Export has no width on purpose.
- **Undo/redo**: History is separate from the Pipeline: reversible patches (see "Edit history patches"). A new change after an undo clears the redo entries. Show original is a view toggle and makes no entry.
- **Persistence**: Pipeline and History are saved per Document and survive closing it. Stored in the Document's row, keyed by its permanent id; the Source is stored by content hash, so it can never move or change and there is no "changed Source" state. History is capped at 100 entries.
- **Render cache**: A cache, not saved state. In the R2 bucket under `renders/`, with copies on disk under `.data/render-cache/`, keyed by a hash of the Source plus every Step up to that point, so a change re-renders only what the key no longer matches. Each server's copies are capped at 2 GB, least recently used removed first, and R2's go after 30 days; there is no per-Step cleanup.
- **Preview**: Sharp on the server applies the Steps to the real image and then shrinks the result to at most 2560 px for display, so a pixel size in a Step (extract, resize, blur sigma) means the same in the preview as in the export. Every tool uses the same engine as the export. A downscaled proxy was dropped: it needs every pixel-sized option rescaled, which cannot be done faithfully for tools like convolve or composite. There is no zoom to full size; Export is always full size. WebGPU is deferred: it would only speed up slider scrubbing for a few simple tools and needs a shader per tool. Revisit only if scrubbing feels laggy.
- **Thumbnails**: 48 px in the sidebar, made at 96 px, showing the Pipeline up to that Step. Only for expanded Documents, cached like any Render. A Step that cannot be shown yet (an upscale before it is not rendered, a Step not set up) has none.
- **Disk use**: Full-size results of Sharp Steps are not stored; they are recomputed from the Source. AI Step results are kept as Results, never evicted (see "AI tools and Results").
- **Apply button**: None for fast (Sharp) Steps: the preview re-renders shortly after each change. AI Steps (Upscale first) keep an explicit Run, because each is a long GPU job. Changing its options marks the Step "out of date", the preview keeps the last Render, and later Steps wait.
- **Undo entries**: One entry per committed change. Every edit in an options form is debounced (`use-debounce`, 400 ms) and flushed when a field loses focus or the form closes, so a run of typing or a slider drag is one entry.
- **Upscale**: No longer its own tab. It is a tool under AI in the browser and a Step in the Pipeline. Its sidebar row shows state: rendering with percent and Cancel, out of date, or failed.
- **Tools needing extra input**: Join channel, Boolean (second image), Affine, Recomb, Convolve (matrix), Resize/Extend/Flatten backgrounds and Tint (colour). All included. Needs three new form fields (below). A Step that points at another image stores that Source's id and shows a clear "image not found" state if the Source was deleted.

## Editor build order (all five steps built)

1. Per-Document Pipeline model, saved to the server and restored on open, with its Edit history. Reuse the workflow node schema.
2. Rendering with the cache (Sharp Steps live, Upscale on Run).
3. Sidebar: collapsible Document with its Step list, drag to reorder, off and delete.
4. Tools browser (search, groups) and the option forms for the existing tools, shown for the selected Step.
5. New form fields, then the remaining tools:
   - image chooser (system file dialog, or pick from open Documents);
   - matrix/kernel grid editor;
   - colour picker (CSS string or `{r, g, b, alpha}`).

## What the editor reuses

- Step model and edits: `src/features/pipeline/pipeline.ts`, `document-change.ts`; a workflow's edits: `src/features/workflows/workflow-edit.ts`.
- Option forms generated from the image CLI's schema, with plain-words problems: `sharp-op-fields.ts`, `sharp-option-field.tsx`, `sharp-options-form.tsx`.
- Upscale settings form: `src/features/upscale/`.
- Export formats and per-format fields: `src/features/export/`.
- Segments of a workflow's Pipeline, its Input layer and the pipeline each item runs through: `src/features/workflows/segments.ts`; the Input layer's kind and rules: `src/features/pipeline/input-layer.ts` and `input-layer-rules.ts`.

## Working rules for this project

Follow the production bar above. Write tests first. Check `vitest run` exit code, not just the pass count (unhandled errors fail the run). Do not commit without being asked.

## Not checked by the tests

Both are to be closed in the [launch readiness to-do](launch-readiness-todo.md).

- **A real upscale without a GPU.** `src/lib/images/upscale-gpu.model.test.ts` (`pnpm test:models`) runs one real upscale (a 16×16 image, 2×, with `4xLSDIRCompactC3`, the lightest upscale model) only where `vulkaninfo` reports a GPU, and is skipped elsewhere, such as in Claude's sandbox. Everywhere else the Upscayl adapter is tested against a fake CLI and a fake engine, and no end-to-end spec runs an AI step.
- **The rate limits over HTTP.** The limiter and the guards are tested on their own (`rate-limiter.test.ts`, `guard.test.ts`); no end-to-end spec sends a route past its limit.
