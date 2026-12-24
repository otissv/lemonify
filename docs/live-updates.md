# Live updates

Tabs of the same account stay in step. When one tab saves, undoes, redoes, renames, deletes, reorders or adds a document, or an AI job, result, workflow, workflow run, library image, API key, approved agent, webhook or the person's key bindings change, every other tab of that person updates without a reload. The same holds for changes made with the command line, or by any other process that runs Lemonify's core.

## The library

Uploading a new image to the library or deleting one sends `sources.changed` (`SourceService`; uploading an image the person already has sends nothing, and a delete of several images sends one event when at least one went). The tab that made the change knows it from the reply, so the event names that tab, which passes over it. Any other tab reads the page of images it shows again, keeping the old one on screen meanwhile and once however many changes arrive while it reads, and the library page lets go of a selected image that is gone, so an image deleted with `source delete` never stays on screen to be acted on. What uses an image (the details panel's "Used by", and whether Delete is allowed) is read again whenever a document or workflow changes or is made or deleted, as those events say, since any of them may start or stop using an image.

Importing, exporting or deleting a LUT sends `luts.changed` (`LutService`; importing a LUT the person already has under the same name sends nothing). A tab showing LUTs reads its lists again, unless it made the change itself and learned of it from the reply, and the browser engines forget what they knew of LUTs, so a step whose LUT was added or removed is drawn anew.

Changing, undoing or redoing the recipe of a LUT sends `recipe.updated` with the LUT's id, the recipe's revision and when it changed (`RecipeService`). It goes to the person whose recipe it is, as each has their own of a standard LUT. A tab that has the recipe open brings it up to date as it does a document, and every tab reads again what uses the LUTs it shows, since a recipe may start or stop using one. After `luts.changed` a tab does the same, since a recipe goes with its LUT, and lets go of each open recipe whose LUT is gone.

## What a tab does with an event

Everything read from the server is kept in the tab's query cache and stays good until an event says otherwise, so nothing is read again on a timer or because a page was opened twice (decisions 1 and 4 of the [server data to-do](server-data-todo.md)). `documents.changed` marks only the document lists out of date. `document.updated` reads the document again when it is open and newer than what the tab holds, and marks the lists out of date when they sort by date. `workflows.changed` and `workflow.updated` do the same for workflows, `keybindings.changed` for the keyboard shortcuts, `api-keys.changed` for the list of API keys, `agents.changed` for the list of approved agents, `webhooks.changed` for the webhooks and their messages (sent too each time a message was tried), and `activity.changed` for the activity of the account, which the tab that did something hears as well, since no reply says it. `search.changed`, `captions.changed` and `texts.changed` mark what a library search finds out of date, with the count of images still waiting, the captions or the read texts. `run.changed` names a workflow run that started, had an image start or end, was stopped or was deleted: the tab reads that one run again, or its lists of runs when none of them has it yet, and once more, not many times, when several images end while it is reading. Names of documents and workflows used by layers are read again when a list they come from changes. What the canvas draws from follows the same rule: a changed image, LUT, AI result, document or workflow is only marked out of date, and is read again when a picture on screen needs it, while `picture.changed` and `results.changed` make the server's pictures that are on screen again.

A tab passes over the events its own changes cause, since the reply already told it (decision 7). Each tab makes an id when it loads and sends it with every request as `X-Tab-Id`; the server puts it on the `documents.changed`, `document.updated`, `workflows.changed`, `workflow.updated`, `recipe.updated`, `run.changed`, `keybindings.changed`, `api-keys.changed`, `agents.changed` and `webhooks.changed` events of that request (`TabPublisher`), and a tab ignores an event with its own id. The id names a page load and nothing about the person. While a change to a list or to the shortcuts is still being sent, an event from elsewhere waits until it is settled, so an old name never flashes back.

## Jobs

Every Job that ends, done, failed or cancelled, sends `job.finished` with its id to its owner, from whichever process ended it (`AnnouncedJobDao` wraps the job store, so a worker's finish and a waiting Job dropped by a cancel are both told). A tab waiting for a picture the server makes (a preview, thumbnails, a workflow's pictures, the size of a picture) reads the Job once, then again only when it hears that event, instead of asking every 500 ms (`waitForJob`). It starts listening before it reads, so an end announced while it reads is not missed, and it reads again whenever it catches up after a time when it could not hear. A Job whose progress is shown (an export, an AI step) is still read every 500 ms for its progress, and at once when it ends.

While a browser engine draws a document's canvas or a workflow's diagram, most changes need no Job at all: the tab draws them itself the moment they are made, from its own plan. The tab waits on this event only for what the server draws, the picture through a step the browser has no version of and the small pictures of such steps, which the server keeps as tiles the engine draws the rest on (decisions 5, 36 and 37 of the [browser preview to-do](browser-preview-todo.md)). The event is the same for them, so a picture made because a CLI command changed the document reaches the tab the same way as one the tab asked for.

## How it works

The website holds a WebSocket server of its own, next to the web server, on `LEMONIFY_REALTIME_PORT` (default the website's `PORT` plus one, so 4001, bound to `LEMONIFY_REALTIME_HOST`, default `127.0.0.1`). TanStack Start's production output is a plain request handler that cannot host WebSockets, so the listener is a separate `http.Server` started with the web runtime. The command line never listens: it sends its changes to the web server, which tells the tabs (see below). The browser is told where to connect by `LEMONIFY_REALTIME_URL`; unset, it is `ws://<site host>:<port>/realtime`, or `wss` when the site is `https`.

Events carry only ids and revisions, never content. A tab that hears "document X is now at revision N" reads the document through the API as the signed-in person, so the realtime channel cannot leak data the person could not already read. The hub routes an event only to connections of the user it concerns.

The channel also carries nothing from the browser: the server accepts no messages and closes a connection that sends one. This keeps the transport ready for collaboration (several people, presence, comments) without becoming a second write path with its own rules.

## Changes made by other processes

Every process other than the web server (each CLI command and each job worker) sends what changed to the web server through a local socket, `run/lemonify.sock` in the data folder (`LEMONIFY_DATA_DIR`), and the web server passes each change to the person's tabs as if it had made it. Each change is one line of JSON, `{"v":1,"type":"change","userId":…,"event":…}`, where `event` is the same event the tabs are sent, so it too carries only ids and revisions. The same socket carries `{"v":1,"type":"queued","pools":[…]}` when a process queued jobs, so the web server's workers start on them at once ([architecture](architecture.md)). The web server checks every line against that schema and logs and drops one that fails it; a line longer than 16 KiB closes the connection. A heartbeat is the web server's own and is never accepted from another process.

Only the user who runs Lemonify can reach the socket: its folder is created with mode 0700 (and tightened if it was looser), the web server refuses a folder that belongs to another user, and the socket itself is 0600. Any process of that user can send a change for any person, which is safe because a change says only that something changed, and a `queued` message names no job or person; a tab still reads the content through its own authorised requests.

Sending never slows a command. Publishing writes to the socket without waiting; with no web server running there are no tabs, the connection fails at once and the change is dropped without a word. A command ends by writing what is still waiting, for at most a second. Changes waiting beyond 1 MiB, because the web server is not reading them, are dropped with one warning. A lost connection is opened again by the next change, so a restarted web server hears from processes that were already running.

When the web server starts it removes a socket left by one that was killed. If another web server is still listening on the same data folder it refuses to start, since the two would split the changes between them; give each its own `LEMONIFY_DATA_DIR`. A data folder whose socket path would pass the 103 bytes every supported system allows is refused when the configuration is read, naming `LEMONIFY_DATA_DIR`.

## Changes made on another web server

Each web server tells its own tabs at once and sends the same event to the others through a Valkey channel (`OtherServers`), whether the change was made by one of its own services or came to it through the local socket. A server ignores what it sent itself, and drops with a warning a message that does not fit the schema. Sending never waits and never fails a change. When a server starts listening again after losing Valkey, it closes its tabs' connections, since changes made elsewhere may have been missed; each tab connects again and reads what it shows, as after any connection loss.

## Edits made in two tabs at once

A tab with edits not yet saved finishes sending them first. If the server refuses one because the document moved on, the tab reads the newer document and replays its waiting edits on top, dropping any that no longer apply and saying so. A tab with nothing waiting simply shows the newer document.

## Connection loss

The browser reconnects by itself, waiting 1 s, 2 s, 4 s and so on up to 30 s with random spread, and starting again once a connection has stayed up. The server sends a heartbeat every 30 s; a tab that hears nothing for 75 s treats the connection as dead. On every (re)connection, when the tab is shown again and when the network returns, the tab reads its lists, the library and open documents, so nothing missed is lost, including a change a command made while the web server was down. After 3 s without a connection a status message says live updates are down. When the server ends a sign-in (close code 4401) the tab stops trying.

## Hardening

- The handshake checks the `Origin` header against the site's trusted origins, so another website cannot open a connection with the person's cookie (cross-site WebSocket hijacking). A missing origin is refused.
- The person must have a valid session cookie at the handshake and the session is checked again every 60 s; an ended session closes the connection with 4401.
- Handshakes are rate limited per address and per user (a burst of 60, then one a second). A person may hold 20 connections on all web servers together, counted in Valkey, and each server 2000; beyond either it answers 503 with `Retry-After`. A connection counts until it closes, or for 75 seconds after its server stops saying it is open. While Valkey cannot be reached a tab still connects.
- Messages are limited to 1 KiB, compression is off, and a client whose send buffer passes 1 MiB is dropped (1013) rather than slowing the others.
- Any path other than `/realtime` is 404; plain HTTP requests are 426.

## Running behind a proxy

Cookies are scoped to the host, not the port, so the session cookie reaches the realtime port. In production serve it over TLS: route a path or subdomain of the site to the realtime port at the proxy and set `LEMONIFY_REALTIME_URL` to the public `wss://` address. Keep `LEMONIFY_REALTIME_HOST` on a private interface when a proxy is in front.
