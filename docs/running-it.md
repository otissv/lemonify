# Running it

How to see whether Lemonify works, be told when it does not, and look back at what was done with an account. It is section 7 of the [API to-do](api-todo.md).

## Health checks

`GET /health` answers 200 as long as the web server's process answers at all, and looks at nothing else. Use it to decide whether to restart the process.

`GET /health/ready` says whether the server can do its work: 200 when the database, Valkey and its workers can be used, 503 otherwise. Use it to decide whether to send it visitors. The answer names each part as `ok` or `unavailable`, never why; the reason is in the log. The workers can be used when at least one CPU worker process is ready. GPU workers start only when there is AI work, so they are not counted. Each part has 2 seconds to answer, and an answer is given again for 2 seconds, so many questions at once reach the database once.

Both are open to anyone, count against no limit and may not be cached.

## Metrics

`GET /metrics` answers in the Prometheus text format, to a program that sends `Authorization: Bearer` with `LEMONIFY_METRICS_TOKEN` (at least 32 characters). Without that setting there is nothing at the address, since the metrics tell a stranger how busy the site is.

| Metric                                 | What it says                                                                    | Of          |
| -------------------------------------- | ------------------------------------------------------------------------------- | ----------- |
| `lemonify_requests_total`              | Requests by endpoint and status; errors are those with a status of 500 and over | This server |
| `lemonify_request_duration_seconds`    | How long each took to start its answer                                          | This server |
| `lemonify_tool_uses_total`             | Tools used by agents, by how each use ended                                     | This server |
| `lemonify_tool_duration_seconds`       | How long each use of a tool took                                                | This server |
| `lemonify_open_tabs`                   | Tabs connected for live updates                                                 | This server |
| `lemonify_queue_readable`              | 1 when the queue could be read; without it nothing below is there               | All servers |
| `lemonify_jobs`                        | Jobs waiting and running, by pool and kind                                      | All servers |
| `lemonify_jobs_longest_wait_seconds`   | How long the job that waits longest has waited                                  | All servers |
| `lemonify_jobs_ended_recently`         | Jobs done, failed and cancelled in the last 5 minutes                           | All servers |
| `lemonify_job_recent_duration_seconds` | How long those ran: the median, and what 95 of 100 stayed under                 | All servers |

An endpoint is named by its address with `{id}` in place of an id, so there are as many names as endpoints however many documents there are, and an unknown address is counted as one.

## Alerts

Each web server checks every minute whether something is past its limit over the last 5 minutes. An alert is written to the log as an error, and emailed to `LEMONIFY_ALERT_EMAIL` when Resend is set up. It is told once when it starts and once when it is over, which is after three checks in a row found nothing. Alerts about the queue are kept in the database, so several servers tell each once.

| Setting                             | Default | An alert when                                                                                                |
| ----------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| `LEMONIFY_ALERT_ERROR_PERCENT`      | 5       | More of an endpoint's requests than this went wrong on our side, of at least 20                              |
| `LEMONIFY_ALERT_SLOW_PERCENT`       | 10      | More of its answers than this took longer than `LEMONIFY_ALERT_SLOW_MS` (default 2000), of at least 20       |
| `LEMONIFY_ALERT_WAITING_MINUTES`    | 10      | A job a person waits for has waited longer; a run or indexing only counts when no job of its pool is running |
| `LEMONIFY_ALERT_FAILED_JOB_PERCENT` | 20      | More of one kind of job than this failed, of at least 5                                                      |

A server that is down cannot say so. Have something outside it read `/health/ready`.

## Activity

What was done with an account that its person may want to look back at: sign-ins, API keys made and cancelled, agents approved and removed, webhooks made and removed, and deletions of two or more things at once. Each says what, when, through what (the website, the command line, or which key or agent) and in which request. The name of a key or agent is the one it had then, and of a webhook only its host is kept, since the rest of an address may hold a key.

A person sees theirs under Account, Activity, with `activity list`, or at `GET /api/v1/activity`. No key or agent can read it, so a stolen key cannot show its thief what was noticed. It cannot be changed or deleted there. It is kept for `LEMONIFY_ACTIVITY_RETENTION_DAYS` (default 365) and outlives the account, so what was done before an account was deleted can still be found in the `activity` table.

Writing it down never stops what was done: when it cannot be kept, all of it goes to the log as an error.

## Webhooks

An app is told when an export, AI step or workflow run ends. What is sent, and how an app checks it, is in the guide at `/developers`.

**A message is never lost or made up.** It is written in the same transaction that ends the job or run (`addWebhookNews`), whichever process does so, so either both are kept or neither is. The web servers, and `worker` on the command line, look for messages that are due every 2 seconds (`WebhookDeliverer`). Each is taken by one server for a minute; when that server dies the message is due again. An app can therefore hear the same message twice, with the same `webhook-id`. A run whose process died between its last job and its end is ended within about a minute (`closeEndedRuns`).

**A slow app keeps nobody waiting.** A server sends at most 20 messages at once and one at a time to each webhook, with 10 seconds for each.

**A message that is not taken** is sent again after 5 seconds, 30 seconds, 2 minutes, 10 minutes, 1 hour, 6 hours and 24 hours. When it is given up and the webhook took nothing since the message was made, the webhook is turned off; so is one that answers 410. Its person turns it on again.

**It cannot be used to reach our own network** (`WebhookPoster`). Only `https://` is sent to. The name is looked up once, every address it leads to must be a public one, and the request goes to the very address that was checked, so a name that changes its answer a moment later leads nowhere else. Answers that send it on are not followed, and what an app answers is not shown, only its status. This holds when a webhook is made and each time something is sent.

**Secrets** must be read again to sign, so they are not hashed as API keys are. They are encrypted with a key made from `LEMONIFY_AUTH_SECRET`, each bound to its webhook. After that setting is changed they cannot be read: the webhooks are turned off at their next message, which says so, and must be made again.

A person has at most 10 webhooks. Only the person, signed in, can see or change them. Messages are kept as long as jobs are (`LEMONIFY_JOB_RETENTION_DAYS`).
