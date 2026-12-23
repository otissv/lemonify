# Launch readiness to-do

A list of what needs doing, in build order, not a plan. This is the last phase: work that was deferred while the editor, documents, jobs and workflows were built (all five slices of the [editor pipeline plan](editor-pipeline-plan.md)), and that must be done before Lemonify can be called complete. Every item is built test first, and `tsc`, `biome check .`, Vitest and the Playwright run pass at the end of each section. Every new behaviour gets its website control and its CLI command in the same change, registered in `scripts/images/commands/parity.ts`.

Already built, and not part of this phase: sign-up, sign-in, the confirmation email and password reset by email through Resend, with their rate limits ([authentication](authentication.md)).

## Decisions

Added 2026-11-30. Deferred until release is near: none is to be decided before then.

| #   | Decision                           | Status   | Rule |
| --- | ---------------------------------- | -------- | ---- |
| 1   | Which account features to add?     | Deferred |      |
| 2   | Two-factor sign-in?                | Deferred |      |
| 3   | How to check real email delivery?  | Deferred |      |
| 4   | What "upscale without a GPU" means | Deferred |      |

## 1. Rate limits over HTTP

- [ ] Tests first: a Playwright project of its own, with its own web server, port and database, started with `LEMONIFY_RATE_LIMIT_MULTIPLIER=1` (the main run uses 100, which no spec can get past). It sends a sign-in route, an email route and an upload route past their limits and checks the 429 answer, its message and `Retry-After`, that another address is not limited, and that the route answers again once the window has passed.
- [ ] Remove "The rate limits over HTTP" from "Not checked by the tests" in the editor pipeline plan.

## 2. Authentication

- [ ] Items are written once decisions 1 to 3 are agreed.

## 3. Upscale without a GPU

- [ ] Items are written once decision 4 is agreed.

## 4. Backups

- [ ] Back up the R2 bucket, or turn on its own protection against deletes.
- [ ] Back up the database and the bucket together, since each is useless without the other, on a schedule and away from the machine.
- [ ] Restore one on a clean machine, write down the steps, and repeat it regularly. A database restored under another name needs `pnpm bucket:claim <bucket>` ([architecture](architecture.md#where-files-are-kept)).

## 5. Automatic checks

- [ ] Run `tsc`, `biome check .`, Vitest, the build and the Playwright run on every push, and stop a merge that fails.
- [ ] Run `pnpm test:models`, the tests of the real AI models, on a schedule and before a release that changes a model.
- [ ] Keep the downloaded models between runs, so only the first one downloads the 6 GB.
- [ ] Run `pnpm models:install` when the app is deployed, before it takes visitors, so nobody's first upload waits for a download.
- [ ] Check dependencies for known security problems on a schedule.

## 6. Load testing

- [ ] Measure how many people one server can handle, for reading, editing, tiles and AI jobs, and write down what gives way first.
- [ ] Hold the agreed speed under that load, and repeat the test before each large release.
