# Lemonify

Lemonify is a command-line image toolkit with a web editor on top. The CLI is the product: it edits images with [Sharp](https://sharp.pixelplumbing.com/), upscales them with [Upscayl](https://upscayl.org/) on the GPU, and runs saved workflows. Every command takes a JSON job and prints JSON, so people at a terminal, scripts and AI agents all use it the same way. The web editor is an add-on that gives the same operations a visual interface, for people who would rather click than type.

## How it works

**Two front doors, one set of services.** The CLI and the website are separate ways in to the same services. Neither contains image or data rules of its own, so anything the editor can do the CLI can do, and the reverse.

| Layer       | Does                                                                                                                                                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI, API    | The two front doors. The API sits behind middleware that signs the caller in, checks the request and rate-limits it; the CLI acts as a named user. Each calls one service. |
| Services    | All the rules: who may touch what, editing a pipeline, undo history, planning a render, queueing and running jobs, running a workflow.                                     |
| Tools, DAOs | Tools do the image work (Sharp, Upscayl, the folder of uploaded images). DAOs are the only code that touches the database.                                                 |

Services depend on interfaces for tools and DAOs, never on a specific database or library. Changing the database means writing a new set of DAO classes; the services, the API and the CLI stay as they are. Ownership is checked inside the services, not in the API, because queued jobs and workflow runs have no web request at all.

**The CLI runs where the data is.** On a server, a person or agent signs in to the machine and runs `lemonify` there; on a developer's machine, that machine is the server. There is no network connection between a CLI and a server, so a command needs no key. The CLI and the web server on one machine share one database and one job queue.

**Apps and scripts elsewhere use the API.** They sign in with an API key, read only or with full access, made under Account, API keys on the website or with `api-key create`. The website's `/developers` page says how to use the API and lists every endpoint, and `api document` prints the same as an OpenAPI document.

**Apps are told when work ends.** A webhook, made under Account, Webhooks or with `webhook create`, sends a signed message to an address of yours each time an export, AI step or workflow run ends.

**You can see whether it runs.** `/health` and `/health/ready` say whether the website works, `/metrics` how busy it is, and an email when something passes its limit. Account, Activity shows what was done with your account. See [running it](docs/running-it.md).

**AI agents use MCP.** An agent's app is given the website's address with `/mcp` after it, and its person approves it in the browser, read only or with full access. It can then find, edit, look at and export images, and run workflows; it asks its person before it deletes anything. Account, Agents on the website and `agent list` show the approved ones and remove them. See [authentication](docs/authentication.md#agents) and [Agents over MCP](docs/api-design.md#agents-over-mcp).

**A job queue keeps the server fair.** Slow work (renders, upscales, exports, each image of a workflow run) is queued as a Job and run by worker processes the web server starts: CPU workers for Sharp, and a GPU worker for Upscayl that runs only while there is AI work, so a long upscale never blocks a preview and no render slows the website down. Waiting jobs are served in turn per image and per workflow run, so no single image or workflow can hog the server. Consecutive Sharp steps run as one pass, and images that share an upscale model are upscaled in one batch. Jobs survive a restart.

**Images are edited, never changed.** An uploaded image is kept as it was. What you do to it is a pipeline of steps (41 Sharp tools across geometry, filters and colour, plus AI tools, starting with upscale) that can be edited, reordered, switched off and undone. Previews and exports run the real pipeline, so what you see is what you export.

## Core ideas

These terms are used the same way in code and docs; the full list is in [docs/glossary.md](docs/glossary.md).

| Term         | Means                                                                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------------------- |
| **Source**   | An image a user uploaded, stored as a plain file by its content hash and never modified.                              |
| **Document** | The editable thing: an owner, a Source, a pipeline of steps and an undo history, kept in Postgres.                    |
| **Render**   | A cheap image computed from a Document (a preview or thumbnail). A disposable cache.                                  |
| **Result**   | An image that cost real work or was asked for (an AI Step, an export, a run). Kept until deleted.                     |
| **Job**      | One piece of queued server work, with progress, that can be cancelled.                                                |
| **Workflow** | A reusable pipeline, with a canvas like a document's, that runs over many Sources, started and followed from the CLI. |

## Requirements

| Requirement                   | Needed for                            | Notes                                                                                                                                                |
| ----------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js 22.18 or newer        | Everything                            | Developed on Node 24.                                                                                                                                |
| pnpm 10                       | Everything                            | Install scripts of dependencies are blocked by default.                                                                                              |
| A GPU with a Vulkan driver    | AI upscale only                       | Every other feature runs on the CPU. See [doc/cli.md](doc/cli.md) for driver setup.                                                                  |
| `vulkan-tools` (`vulkaninfo`) | ONNX AI tools on the GPU              | Reads the GPU's free memory; a model that does not fit runs on the CPU (AI tools decision 49).                                                       |
| Postgres 18 with pgvector     | Everything                            | `compose.yaml` runs one in Docker; see Getting started. pgvector keeps search by meaning's numbers ([search by meaning](docs/search-by-meaning.md)). |
| Valkey 9 or Redis 7           | The website                           | `compose.yaml` runs Valkey 9.2 in Docker. Rate limits are kept in it ([API design](docs/api-design.md)).                                             |
| Cloudflare R2 buckets         | Everything but the stateless commands | One for each environment ([architecture](docs/architecture.md#where-files-are-kept)).                                                                |

## Getting started

Lemonify keeps its data in Postgres, and the website keeps its rate limits in Valkey. The website, the CLI and the tests all read the servers' addresses from the `POSTGRES_` and `VALKEY_` settings in a file at the root of the project (a variable set in the environment wins over the file). Each environment has a file of its own, and none reads another's; copy [.env.example](.env.example) to each and fill it in:

| File        | Read by                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------- |
| `.env`      | The website, the CLI and Docker Compose. Staging and production each have their own, in a folder of their own |
| `.env.test` | `pnpm test`                                                                                                   |
| `.env.e2e`  | `pnpm e2e`                                                                                                    |

`compose.yaml` starts a Postgres 18 server with the pgvector extension and those settings, listening on `POSTGRES_HOST` and `POSTGRES_PORT` only. The app creates its tables, and the `vector` extension, when it starts; on a Postgres server of your own, install pgvector first. It also starts Valkey on `127.0.0.1`, on `VALKEY_PORT`. Only the website uses Valkey, so the CLI and the workers run without it; while it cannot be reached nobody can sign in, and people already signed in go on working.

```bash
docker compose up -d
pnpm install
pnpm images --help
```

Images and other files are kept in a Cloudflare R2 bucket, so make a private one for `.env` and one for `.env.e2e`, each with an API token that may read and write objects in that bucket only. The name of the end-to-end run's must have `e2e` in it, because the run empties it. `pnpm test` keeps files in memory, so `.env.test` needs no `R2_` settings. Without a bucket the website and the CLI do not start.

The first database to use an empty bucket owns it, and the website and the CLI refuse to start with it on another. To move a bucket to another database on purpose, run `pnpm bucket:claim <bucket>` with the new settings; the daily cleanup then removes files that database does not name.

The tests can use the same Postgres server but never a database named in a settings file: each test run migrates a template database and gives every test a copy of its own, and the end-to-end run uses `lemonify_e2e`, which it empties when it starts. A command that cannot reach the server stops with exit code 7 and says where it looked.

To run the web editor as well:

```bash
pnpm dev
```

The editor is served at `http://localhost:4000`, or on the port in the `PORT` environment variable. To build for production:

```bash
pnpm build
```

The full CLI guide, including every command, is in [doc/cli.md](doc/cli.md). An agent skill that teaches an agent to use the CLI is in `skills/images-cli/`.

## CLI commands

The stateless commands work on any image with no database or sign-in. The stateful ones act as a user (`--user <name>`, or `LEMONIFY_USER`, or the only user) on the database and the bucket in the settings.

| Commands                                                                                                                                                                                                              | Does                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sharp`, `info`, `upscale`, `models`, `formats`, `schema`                                                                                                                                                             | Process, inspect and upscale images; list models and formats; print a command's JSON Schema                                                                                                                                     |
| `user list`, `show`                                                                                                                                                                                                   | List the users                                                                                                                                                                                                                  |
| `keys list`, `set`, `unset`, `reset`, `export`, `import`                                                                                                                                                              | Show and change your key bindings                                                                                                                                                                                               |
| `api-key create`, `list`, `cancel`                                                                                                                                                                                    | Make, list and cancel the keys apps and scripts use the API with                                                                                                                                                                |
| `agent list`, `approve`, `remove`                                                                                                                                                                                     | List the AI agents that may act for you over MCP, approve one before it asks, and remove one                                                                                                                                    |
| `webhook create`, `list`, `remove`, `turn-on`, `test`, `deliveries`                                                                                                                                                   | Have apps told when a job or run ends, and see what was sent to them                                                                                                                                                            |
| `activity list`                                                                                                                                                                                                       | List what was done with your account                                                                                                                                                                                            |
| `api document`                                                                                                                                                                                                        | Print the API as an OpenAPI document, with a guide to using it                                                                                                                                                                  |
| `source add`, `list`, `usage`, `delete`                                                                                                                                                                               | Upload images as sources, list them, say what uses one, or delete those nothing uses                                                                                                                                            |
| `document create`, `canvas`, `list`, `show`, `preview`, `rename`, `move`, `delete`, `undo`, `redo`, `step add`, `remove`, `move`, `set`, `reset`, `rename`, `enable`, `disable`, `group`, `ungroup`, `convert`, `run` | Create and edit documents (also from a workflow, `--from-workflow`): a pipeline of steps, in groups and embedded document layers, with document and workflow layers that draw your other items, at any depth, with undo history |
| `ai tools`, `ai catalogue <tool>`                                                                                                                                                                                     | List the AI tools a step can run, and a tool's models                                                                                                                                                                           |
| `export <documentId> --out <path>`                                                                                                                                                                                    | Render a document at full size and write it                                                                                                                                                                                     |
| `export formats`                                                                                                                                                                                                      | List the formats this machine can export to                                                                                                                                                                                     |
| `document export <id> --out <path>`                                                                                                                                                                                   | Write the document itself (pipeline, images, AI results) to a `.lemon` file                                                                                                                                                     |
| `document import <file>`                                                                                                                                                                                              | Make a new document from a `.lemon` file                                                                                                                                                                                        |
| `workflow create`, `show`, `list`, `update`, `rename`, `undo`, `redo`, `delete`, `run`, `results`, `runs`, `cancel`, `run delete`                                                                                     | Save a workflow (also from a document, `--from-document` with `--input-layer`) and run it over its sources                                                                                                                      |
| `result list`, `show`, `delete`, `save`, `clear-unused`                                                                                                                                                               | Manage the images that cost work or were asked for                                                                                                                                                                              |
| `job list`, `show`, `cancel`                                                                                                                                                                                          | Follow and cancel queued work                                                                                                                                                                                                   |
| `worker`                                                                                                                                                                                                              | Take jobs from the queue until stopped                                                                                                                                                                                          |

`document preview <id> --out <path>` writes the picture the editor's canvas shows (`--original` for the image as opened, `--before-step <stepId>` for the picture that step acts on, which is what the editor shows while an `extract` step is selected and what its left, top, width and height are measured on, `--region x,y,w,h` for part of it as fractions from 0 to 1, `--width` to shrink it), and prints the picture's size in its own pixels, `workflow preview <id> --out <path> [--node <id>] [--source <id>]` does the same for the large picture the workflow page shows beside its diagram (the output when no `--node` is given), with the input image chosen in the filmstrip drawn in its Input layer (`--source`, else the last added), and every command that edits a document takes `--preview <path>` to write that picture after the change, so the CLI can see what it did. The file type follows the extension (`.webp`, `.png`, `.jpg`), and the result lists AI steps still waiting and steps left out of the picture.

A command that waits for its jobs (`export`, `workflow run --follow`) leaves them to the web server's workers when a web server is running, so however many commands run at once, no more jobs run than the server's pool allows; with no web server it does the work in its own process, so no server or worker is needed. `worker` is only for doing queued work when no server is running. How the processes fit together: [architecture](docs/architecture.md).

## Configuration

Settings are environment variables, read from `.env` too, or from the tests' own files (see [Getting started](#getting-started)). The `POSTGRES_` settings above and the `R2_` settings are required, and the website also needs `VALKEY_PASSWORD`; `VALKEY_HOST` (default `127.0.0.1`), `VALKEY_PORT` (default 6379), `VALKEY_TLS` (`true` when it is reached over a network) and `VALKEY_PREFIX` (what its keys start with, default `lemonify`) are optional. Images, results, LUTs and renders are kept in a Cloudflare R2 bucket: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` (and `R2_ENDPOINT`, for a bucket with an address of its own, such as one kept in the EU). A bucket belongs to one database; see [architecture](docs/architecture.md#where-files-are-kept). `LEMONIFY_FILE_CACHE_BYTES` (default 20 GB) is how much of the images, results and LUTs each server keeps copies of. `LEMONIFY_ENV_FILE` names a file to read in place of `.env`, which is how the tests are given theirs. `LEMONIFY_DATABASE_POOL_SIZE` (default 10) sets how many connections each process keeps open. The `LEMONIFY_*` settings are all optional: `LEMONIFY_DATA_DIR` (default `.data`), `LEMONIFY_CPU_WORKERS` (how many CPU worker processes the web server starts, each running one job at a time; default one per core beyond the 4 kept for the web server, at least 1 and at most 4), `LEMONIFY_GPU_WORKERS` (how many GPU worker processes it starts while there is AI work; default 1, one per GPU), `LEMONIFY_ONNX_DEVICE` (where Denoise, Face restoration, Colourise, Deblur, Low-light enhance, Remove background, Click to select, Object removal, Depth map, Portrait focus, Sky selection, Person selection, Face selection, Smart crop and the ONNX tools after them run: `webgpu`, the default, or `cpu` for a machine with no GPU; search by meaning, [captions](docs/captions.md) and [text reading](docs/text-reading.md) always run on the CPU), `LEMONIFY_MAX_UPLOAD_BYTES`, `LEMONIFY_MAX_BUNDLE_BYTES`, `LEMONIFY_MAX_RESULT_BYTES_PER_USER`, `LEMONIFY_MAX_STROKE_BYTES_PER_USER` (what one account's painted strokes may take in all its documents, default 1 GB), `LEMONIFY_MAX_DEPTH_BYTES_PER_USER` (what one account's Portrait focus depths may take in all its documents, default 1 GB), `PORT` (the website's port, default 4000; the next two follow it unless set), `LEMONIFY_BASE_URL` (the website's address: `https://`, or `http://` on `localhost` only), `LEMONIFY_REALTIME_PORT`, `LEMONIFY_REALTIME_HOST`, `LEMONIFY_REALTIME_URL` (see [live updates](docs/live-updates.md)), `LEMONIFY_RESEND_API_KEY`, `LEMONIFY_EMAIL_FROM` (see [authentication](docs/authentication.md)), `LEMONIFY_METRICS_TOKEN`, `LEMONIFY_ALERT_EMAIL`, the limits that raise an alert and `LEMONIFY_ACTIVITY_RETENTION_DAYS` (see [running it](docs/running-it.md)) and others, defined in `src/server/config/config.ts`. Users sign up on the website; the CLI never creates one except the single local user on a machine that has none.

## Scripts

| Script                  | Does                                                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm images <command>` | Runs the image CLI, for example `pnpm images --help`                                                                                                      |
| `pnpm dev`              | Starts the web editor's dev server on `PORT` (default 4000)                                                                                               |
| `pnpm build`            | Builds for production                                                                                                                                     |
| `pnpm test`             | Runs the tests once (Vitest), with stand-ins for the AI models                                                                                            |
| `pnpm test:models`      | Downloads the AI models, then runs the tests that use the real ones (`*.model.test.ts`)                                                                   |
| `pnpm models:install`   | Downloads every AI model (about 6 GB the first time) and checks each file; run it on a new machine before the app starts                                  |
| `pnpm e2e`              | Downloads the AI models, builds the app and runs the browser tests against the built server and the snapshots in `e2e/` (Playwright; see `e2e/README.md`) |
| `pnpm api:document`     | Saves the API's OpenAPI document (`docs/api/openapi.v1.json`) after a change to it, refusing one that would break apps                                    |
| `pnpm typecheck`        | Runs `tsc --noEmit`                                                                                                                                       |
| `pnpm check`            | Lints and checks formatting with Biome                                                                                                                    |
| `pnpm format`           | Fixes lint and formatting with Biome                                                                                                                      |

Linting and formatting use [Biome](https://biomejs.dev/), configured in `biome.json`. Biome has no type-aware rules, so `pnpm typecheck` is the type check.

## Project layout

| Path                 | Holds                                                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/images/`    | The image CLI                                                                                                                                                                                                                         |
| `src/lib/images/`    | The image logic (Sharp and Upscayl), shared by the CLI and the app                                                                                                                                                                    |
| `src/server/`        | The services, DAOs, tools, job scheduler, worker processes, composition file and HTTP middleware the CLI and the API both use                                                                                                         |
| `src/features/`      | The web editor by feature: documents, pipeline, tools, export, results, AI tools, workflows and more                                                                                                                                  |
| `src/routes/`        | TanStack Router file-based routes, including the API (`/api/v1`), agents' MCP address (`/mcp`) and Better Auth's own (`/api/auth`)                                                                                                    |
| `migrations/`        | Knex migrations for the Postgres database                                                                                                                                                                                             |
| `src/components/ui/` | Shared UI components ([shadcn/ui](https://ui.shadcn.com/)); add one with `pnpm dlx shadcn@latest add <component>`                                                                                                                     |
| `src/store/`         | What exists only in the browser, and the documents being edited (Zustand)                                                                                                                                                             |
| `skills/images-cli/` | The agent skill for the CLI                                                                                                                                                                                                           |
| `doc/`               | CLI documentation, including the generated Sharp job reference                                                                                                                                                                        |
| `docs/`              | Project design: the [glossary](docs/glossary.md), the [architecture](docs/architecture.md) (processes, Postgres, the job workers), the [editor and server plan](docs/editor-pipeline-plan.md) and [key bindings](docs/keybindings.md) |
| `.data/`             | This server's copies of files in R2, work folders and the local socket (not committed)                                                                                                                                                |

The web editor is built with TanStack Start, React 19 and TypeScript. Its visual design is described in [DESIGN.md](DESIGN.md).
