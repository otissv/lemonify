# API to-do

A list of what needs doing, in build order, not a plan. It builds the [API design](api-design.md): one REST API for the website, other apps and scripts, and an MCP endpoint for agents, in four layers of classes. Decisions are in the design. Everything here is built. The website moved to TanStack Query with it, one resource at a time; what is left of that is in the [server data to-do](server-data-todo.md).

Every route goes through all four layers: API, handler, service, DAO. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section. A new list option, setting or action gets its CLI command in the same change, registered in `scripts/images/commands/parity.ts`. Each service is reviewed as its endpoints are built, not copied across as it is.

## 1. What every endpoint shares

- [x] Try oRPC on one resource: REST addresses, an OpenAPI document from the Zod schemas, a typed client, TanStack Query, streaming a picture and an upload. Keep it only if all of them work. Done on version 1 (decision 26) with keyboard shortcuts, in the running app with a real sign-in and Postgres. The picture and the upload were tried in a scratch copy only.
- [x] Uploads stream through oRPC: version 1 reads a whole file into memory before the handler gets it, so the API layer passes the body on itself, with a test that the first bytes arrive before the last are sent.
- [x] Request bodies in the OpenAPI document: a schema whose outer check hides its shape, such as `keybindingsFileSchema`, comes out blank, so its shape is described and a test fails when a body has none.
- [x] The API layer at `/api/v1`, with middleware for who is asking, rate limits, CSRF, errors and request logs.
- [x] The handler layer: a class for each service and a `HandlerContext`, built in `src/server/composition.ts`.
- [x] A test that fails when an endpoint calls anything but one handler, a handler anything but one service, or anything but a DAO reaches the database (decisions 12 and 13). Better Auth, migrations and startup are the exceptions.
- [x] A test that fails when services call each other in a circle (decision 17).
- [x] All validation in the services; the `.validator()` calls went with the server functions.
- [x] Lists: one shared schema for `q`, `sort`, `limit`, `after` and `before`, one answer shape and one cursor format (decision 19), and one shared hook that keeps them in the URL and localStorage (decision 20). Every paged list uses the schema, the answer and the cursor, and every list a route shows uses the hook; one in a side panel or dialog keeps its page only while it is open.
- [x] **Error codes:** every error has a fixed code, such as `document_in_use`, beside its message, and names the field that was wrong. The codes are listed in the OpenAPI document. Every endpoint of section 4 has its codes.
- [x] **Safe retries:** a request that makes or starts something takes an idempotency key; sending it again with the same key gives the first answer and does nothing twice. The keys are kept in the database for a set time.
- [x] **Edit conflicts everywhere:** every change names the revision it was made on and is refused when that is out of date, renames and moves included. A test fails when a `PUT` or `PATCH` endpoint does not.
- [x] **Versioning rule,** written in the design: what counts as a breaking change to `/api/v1`, and how long an old version keeps working. What counts as breaking is checked by a test; an old version works for 6 months (decision 27).
- [x] **Contract tests:** every endpoint's answers, errors included, are checked against the OpenAPI document, and a breaking change to the document fails.
- [x] **Request ids:** one id for each request, in the response and every log line it causes, the jobs it queues included.

## 2. Rate limits

- [x] Add Valkey to `compose.yaml` and the configuration, after checking its current version and licence. Only commands it shares with Redis are used (decision 24). Valkey 9.2.2, BSD licence; the client is `iovalkey`, MIT, from the Valkey project.
- [x] Limits are kept in Valkey, not in the web server's memory (decisions 24 and 25), so a restart does not clear them.
- [x] Allow a steady rate with short bursts, in place of `FixedWindowRateLimiter`, which refuses everything until its minute is over.
- [x] Every refusal carries `Retry-After`, and every answer says what is left.
- [x] **Limits by cost:** each person and each API key has a limit on work, with an AI job costing more than a rename, beside the limit on requests.
- [x] What happens when the store cannot be reached is chosen and tested: sign-in is refused, reading is let through. Changes by a signed-in person are let through too.
- [x] Update "in-memory fixed windows" in the [editor pipeline plan](editor-pipeline-plan.md) and the limits in [live updates](live-updates.md).

### Ready for several servers

Launched on one server, but nothing may depend on there being only one (decision 25). Moving background work to machines of its own is deferred, in the [worker servers to-do](worker-servers-todo.md).

- [x] Live updates go through Valkey, so a change made on one server reaches tabs connected to another. The limits on open connections are counted there too.
- [x] Image, result, LUT and render files are kept in Cloudflare R2, through its S3-compatible API, and nowhere else (decision 28); each server has only copies it can lose, and nothing starts without the bucket's settings. Checked by the unit tests and the end-to-end run of 2026-12-23 on a real bucket, `e2e/r2.spec.ts` included; that run's only failure was a page whose first picture took more than 5 seconds.
- [x] Each bucket is marked with the database it belongs to, and the website and the CLI refuse to start with it on another (decision 29, "Tie each bucket to its database?"). Checked by `pnpm test` and the same end-to-end run.
- [x] Workers learn of queued jobs through Valkey or the database, not only through the local socket, and daily cleanup runs on one server at a time. Every worker already looks in the database each second; cleanup takes a lock in the database.
- [x] Tests with two web servers on one database: live updates, rate limits, and an edit on each at once. They also found that a server failed the jobs running on another; a job now says which machine runs it and that it is still there.
- [x] Update "One web server process per data folder" in the [editor pipeline plan](editor-pipeline-plan.md), and [architecture](architecture.md) and [live updates](live-updates.md).

## 3. Documents

- [x] `GET /documents` in one query that reads only what the list shows, searched, sorted and paged in the database.
- [x] Create, open, rename, move, delete, change, undo and redo. A change answers with what changed and the row its list shows (decision 7).
- [x] What is needed to draw a document, and one more thing when something new is used.
- [x] Export and import of a document file; documents and workflows made from each other.
- [x] The website uses them, with sections 1 to 3 of the server data to-do done for documents. Their server functions are removed.

## 4. Every other resource

Each through all four layers, with the website moved to it and its server functions and old routes removed.

- [x] Users and sign-in options. Checked by the unit tests, the end-to-end specs these touch and the browser on 2026-12-23.
- [x] Keyboard shortcuts.
- [x] AI tools with their models, in one answer; AI model files. Checked by the unit tests, the end-to-end specs these touch and the browser on 2026-12-23.
- [x] Workflows, their runs and jobs. The workflow list sends summaries, and a name is refused when another of the person's workflows has it. A run is read again when a live update says so, not every second. Checked by the unit tests and the end-to-end runs of 2026-12-23.
- [x] Library images, search, captions and text; select all means all, by search and not by a list of ids (decision 21), and is refused when there are not as many as the person saw. Checked by the unit tests and the end-to-end runs of 2026-12-23.
- [x] LUTs, and LUT export. Checked by the unit tests, the end-to-end specs these touch and the browser on 2026-12-23.
- [x] Results, and export formats. Checked by the unit tests, the end-to-end specs these touch and the browser on 2026-12-23.
- [x] Renders, pictures, tiles and preview copies. Checked by the unit tests, the end-to-end specs these touch and the browser on 2026-12-23.
- [x] The layer tools: paint bucket and wand, masks, Color Range, transparency masks, click to select, AI masks, object removal, portrait focus, AI steps in the browser. Checked by the unit tests, the end-to-end specs these touch and the browser on 2026-12-23.
- [x] Credits, the text reading script and the live updates address. Checked by the unit tests, the end-to-end specs these touch and the browser on 2026-12-23.
- [x] No server function is left, and `server-fns.test.ts` fails if one is added.

## 5. API keys

- [x] Check Better Auth's separate API key package against the installed version, or build our own. Our own: theirs adds addresses outside `/api/v1` and counts limits in its own store ([authentication](authentication.md#api-keys)).
- [x] Make, list and cancel keys, on the website and in the CLI: a name, read only or full access, shown once, only the hash stored, each with its own limits (decision 22).
- [x] A key cannot make keys, approve agents or change the account. The agents' endpoints of section 6 say `isPersonOnly` as those of the keys do.
- [x] The API's documentation, from the OpenAPI document, with how to sign in, page, retry and handle each error: `/developers` on the website, and `api document` in the CLI.

## 6. MCP

- [x] Check Better Auth's separate OAuth server package against the installed version and the current MCP specification. It fits both, so it is used: 1.7.25, like Better Auth, and the specification of 2026-07-28. Agents are known by an address they publish; registering is off ([authentication](authentication.md#agents)).
- [x] Sign-in with OAuth: the person approves an agent, sees the approved ones and removes them, on the website and in the CLI (decision 23).
- [x] Tools the size of a task, through thin handlers of their own that call the services (decision 18), at `/mcp`.
- [x] Limits by cost for each agent, and a confirmation before a tool deletes anything. An app that cannot ask its person cannot delete.

## 7. Running it

How each works is in [running it](running-it.md). Checked by `pnpm test`, `e2e/api.spec.ts` and the browser on 2026-12-24.

- [x] **Health checks:** one address that says the server is up, and one that says the database, Valkey and the workers can be used. `/health` and `/health/ready`.
- [x] **Metrics and alerts:** requests, errors and slow answers for each endpoint, and jobs waiting, failed and how long they take, with an alert when they pass a limit. `/metrics`, with alerts in the log and by email.
- [x] **Audit log:** sign-ins, keys made and cancelled, agents approved and removed, and bulk deletes: who, what, when and through what. Account, Activity on the website and `activity list` in the CLI.
- [x] **Webhooks:** an app is told when a job or run ends. Signed, retried when not received, and never sent to an address inside our own network. Account, Webhooks on the website and `webhook` in the CLI.
