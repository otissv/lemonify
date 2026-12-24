# Authentication

People sign up and sign in on the website with an email address and a password. Better Auth owns accounts, passwords and sessions; its tables come from the migrations, so there is one migration history. A session is an HTTP-only cookie named `lemonify.session_token`, and the API identifies the caller of every request through the `AuthGateway` interface, so services never depend on Better Auth directly.

Other apps and scripts sign in with an API key instead (decision 22, "How do other apps and scripts sign in?", in the [API design](api-design.md)), and AI agents with OAuth (decision 23, "How do agents sign in over MCP?").

## API keys

A person makes a key under Account, API keys on the website or with `api-key create` on the command line, names it, and chooses whether it may only read or has full access. An app sends it as `Authorization: Bearer lemonify_…` with each request to `/api/v1`, and acts as that person. One person may have 20 keys at once. A key works until it is cancelled, which takes effect with the next request. How to use the API is on the website's `/developers` page.

The key is 32 random bytes, shown once when it is made. Only its SHA-256 hash and its first four random characters are stored, so reading the database signs nobody in; a slow password hash would add nothing, since a random key cannot be guessed. The answer that holds the key is marked `no-store` and is not kept for its `Idempotency-Key`, and no log line has it. Every key starts with `lemonify_`, so one that ends up in a repository can be found by a secret scanner.

What a request with a key may do is decided in one place, `guardUser` in `src/server/http/guard.ts`, from what each endpoint says of itself in its contract:

| Request                                                          | Answer                                                                                        |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Has a key that was never made or was cancelled                   | 401 `invalid_api_key`, also when a session cookie came with it: the cookie is never looked at |
| A read only key on an endpoint that is not for reading           | 403 `read_only_key`                                                                           |
| Any key on an endpoint for the person alone, such as `/api-keys` | 403 `person_only`                                                                             |
| Any key on `/api/auth` or the live updates connection            | Not signed in: both know only the session cookie, so a key cannot change the account          |

A `GET` is for reading, and so are the few `POST` endpoints marked `isRead`, which work something out, such as a preview, and keep nothing of it for the person. A test tries every endpoint with a read only key and with a full one.

Each key has rate limits of its own, apart from the person's and the other keys'. When a key was last used is saved at most once a minute, and a request is not refused when that fails. No browser sends a key by itself, so a request to the API with one skips the cross-site check. A name and password for a proxy in front of the website use the same header with another scheme, and are passed over.

Changing or resetting the password does not cancel keys, since apps would stop without a word. Someone who had the person's session could have made one, so after a break-in the person looks at the list and cancels what they do not know.

We built this rather than use Better Auth's separate API key package. That package adds its own addresses outside `/api/v1` and counts limits in its own store, where ours are in Valkey (decision 24, "Where are rate limits kept?"); ours is one table and one service.

## Agents

An AI agent uses Lemonify at `/mcp` once its person has approved it. The person gives the agent's app that address, which is under Account, Agents. The app finds out from it how to sign in, and opens Lemonify in the browser. The person signs in if they are not, sees who asks, and approves or refuses. They choose read only or full access, never more than was asked for. `agent approve` on the command line approves one before it asks. Under Account, Agents or with `agent list` and `agent remove` they see the agents they approved and remove them.

**Better Auth's packages do the OAuth** (`@better-auth/oauth-provider`, `@better-auth/mcp` and `@better-auth/cimd`, at the version of Better Auth itself), set up in `src/server/auth/agent-plugins.ts` by the MCP specification of 2026-07-28. The checks an OAuth server must make are many and easy to get wrong, so they are not ours. Routes of theirs the website has no use for are turned off.

**An agent says who it is with a web address it publishes** (a client ID metadata document). Lemonify reads that address, never one on its own network, and takes the agent's name and where the answer may go from it. Nobody can register an agent here, so an app that knows only that older way cannot connect. A name can be anything, so the approval page also shows the two things that cannot be made up: who published the address, and where the answer goes. It warns when that is a program on the person's own computer, since any program there could be listening. For the same reason such an agent is asked about every time it signs in, even when the person approved it before; one that answers to its own website is asked about once. An agent that stays signed in does not have to sign in again.

**A token works for an hour and only at `/mcp`.** It is signed, and says whose it is, which agent has it and what it may do. An agent that asked to stay signed in renews it. The API does not take it, and `/mcp` takes no cookie and no API key.

**Removing an agent ends it at once,** whatever token it holds: every request looks up whether the agent is still approved, and a token given before it was approved again does not count. Changing or resetting the password does not remove agents, for the same reason it does not cancel keys, so after a break-in the person looks at that list too.

| Request to `/mcp`                                          | Answer                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------- |
| No token, or one that is wrong or over, or a removed agent | 401, saying where to sign in                                |
| A read only agent calls a tool that changes something      | 403 `insufficient_scope`, saying what it lacks              |
| Any agent, for keys, other agents or the account           | There is no tool for it                                     |
| A page of another website                                  | 403, by the check every request that changes something gets |

An agent's request comes to our pages signed, and can be answered for ten minutes. The signature covers every name and value, some of which come more than once, and the router would write such an address anew, so the request is kept whole under one name (`src/features/agents/agent-request.ts`). When an agent cannot ask at all, such as one whose address says nothing, the person is told so on a page of ours, and is never sent on to an address nobody checked.

Better Auth gives tokens only to a website at an `https://` address, or at `http://` on the machine itself, so `LEMONIFY_BASE_URL` must be one of those and the app does not start with any other.

## Email through Resend

Setting `LEMONIFY_RESEND_API_KEY` and `LEMONIFY_EMAIL_FROM` together turns email on. The sender must be an address on a domain verified in Resend, for example `Lemonify <hello@example.com>`; setting only one of the two stops the app at startup with a message naming both. With neither set, the website works as before: sign-up signs the person in at once, and the sign-in page shows no password reset. That is the right setting for local development, the end-to-end tests and a single-user machine.

With email on, two things change. A new account must follow the link in the confirmation email before it can sign in; until then sign-in answers that the email is not confirmed and the page offers to send the link again. And the sign-in page offers "Forgot your password?", which emails a link to a page where the person chooses a new one. Both links work for one hour and once. Following the confirmation link signs the person in. Changing a password signs the account out everywhere, so a stolen session does not survive a reset.

Mail is sent with Resend's HTTP API using the platform `fetch` with a ten second limit, not a client library. Failures are logged with the reason and the kind of email, never the address or the key.

## Activity

Each sign-in, API key made or cancelled, agent approved or removed and webhook made or removed is kept with when it was and what it was done through, so a person can see under Account, Activity what they did not do themselves. No key or agent can read it. See [running it](running-it.md#activity).

## What the design protects against

Sending is done in the background and its failure is only logged. Waiting for Resend would make a request for an address that has an account slower than one for an address that has none, which would tell a stranger who is registered; for the same reason, asking for a reset answers identically either way and nothing is sent for an unknown address.

Each email costs money and can fill a stranger's inbox, so the routes that send one are limited in the `/api/auth` route handler before Better Auth sees the request: five a quarter of an hour per address, and three an hour about any one recipient however many addresses ask. Every sign-in route is also limited to thirty a minute per address to slow password guessing, but for the few an agent's own servers ask, which take no password and have a looser limit, since one app's servers ask for all the people who use it. Better Auth's own limiter is off outside production and cannot see the client address behind a proxy, so it is not relied on. Sign-in itself never sends mail, so a mistyped password cannot be used to flood someone.

Callback and redirect addresses are fixed paths on the site, and Better Auth rejects any other origin that is not in `LEMONIFY_TRUSTED_ORIGINS`, so a link cannot be made to send the person elsewhere. The reset link carries its token in the address, as the standard flow does; the reset page loads nothing from other sites, so the token is not passed on.

## The command line

The command line creates accounts only for the single local user on a machine that has none. It vouches for the address, so that account is confirmed from the start and no email is sent, even when Resend is configured.
