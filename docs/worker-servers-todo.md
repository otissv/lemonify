# Worker servers to-do

**Deferred on 2026-12-23: the rest of the app is built first.** This moves all background work off the machine that serves the website. The decisions are in the [API design](api-design.md): decision 31, "What runs on the worker machines?" (decided), and decision 30, "How many workers may index?" (deferred).

## Why

AI on the CPU shares that CPU with the website, so many people running it would slow the site for everyone. Images are also indexed as they are added (captions, text reading and search by meaning), and nothing limits how many workers that takes. In an end-to-end run on 2026-12-23, indexing took 233 of the 234 seconds of job time and kept all 4 CPU workers busy, at about 7 seconds a caption. A preview goes ahead of indexing in the queue but cannot interrupt a job that has started, so it waits. It also makes the tests that run commands slow, which is why they have a limit of 120 seconds (`CLI_TEST_TIMEOUT` in `e2e/cli.ts`).

## The design

One codebase, started in different roles on different machines (web-queue-worker), not microservices.

| Part          | Its job                                                                                                 | If it stops                                          |
| ------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| App server    | Serves the website and the API, checks who is asking, saves edits, puts slow work in the queue           | The site is down, unless there is another            |
| Worker server | Takes jobs from the queue: AI, indexing, previews, exports and workflow runs                             | The site still works, and that work waits            |
| Postgres      | Accounts, documents and the job queue                                                                    | Everything stops                                     |
| R2            | Images and results, the same for every server                                                            | Images cannot be opened or saved                     |
| Valkey        | Passes on what changed, and counts rate limits                                                           | Live updates stop, and rate limits cannot be counted |

The app server and the workers never need each other's addresses: a job goes through Postgres, its files through R2, and what it changed through Valkey. In development everything still runs on one computer.

**Adding a worker server** is starting the same version on another machine, with the settings of the same Postgres, Valkey and R2 bucket, over a private or encrypted connection. A second app server also needs the same `LEMONIFY_AUTH_SECRET`, and a load balancer in front.

**Updating** is building the new version once, then replacing the servers one at a time: a new one starts, an old one finishes its job and stops. Old and new run side by side on one database for a few minutes, so a change to the database must still work with the old version. The other way is a short planned stop, which is enough until there are people who would notice.

**Scaling** is by hand at launch, with one app server and one worker server. Autoscaling, which starts workers when jobs wait too long and stops them when idle, up to a set maximum, comes when the measurements show it is needed. No AI machine at all while nobody needs one is the cheapest for GPUs, but the first job then waits for a machine to start.

## To do

- [ ] Workers start without a web server, and a setting says which kinds of work each takes.
- [ ] A worker reports what it changed through Valkey, not only through the local socket.
- [ ] AI, indexing and the rest have separate workers on a worker server, so none holds up another. Decide decision 30, "How many workers may index?", here.
- [ ] People take fair turns, for all jobs; most take turns by document or workflow run today.
- [ ] A job whose server crashed goes back in the queue and starts again, with a limit on retries. Today it is marked as failed.
- [ ] A Docker image that starts as an app server or a worker server.
- [ ] Queue length and waiting time are measured, with the metrics in section 7 of the [API to-do](api-todo.md).
- [ ] Autoscaling, once those measurements show it is needed.
- [ ] Measure how much slower a preview is through R2, and the time of the end-to-end run before and after.
- [ ] Update [architecture](architecture.md) and [live updates](live-updates.md).
