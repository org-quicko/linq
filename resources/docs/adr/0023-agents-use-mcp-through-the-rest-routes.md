# 0023 – Agents use MCP, through the REST routes

**Status**: accepted · 2026-12-09.

Extends [0011](./0011-the-api-key-is-the-principal.md) and [0017](./0017-casl-evaluates-api-key-claims.md).

## Context

An AI agent (Claude Code, Codex, Cursor, an MCP Inspector) could use linq
only by having someone hand-write HTTP calls for it, while every such client
now speaks the Model Context Protocol. MCP's tool surface is a second way into
the same data, so the questions that decide whether it is safe are the same
ones the REST API already answers: who is calling, what may they do, and what
does a refusal look like.

Two obvious designs were rejected:

- **The official SDK, with each tool calling services directly.** Every tool
  would re-implement its controller: the load-before-authorize order, the
  claim checked, the cache invalidation, the error envelope. That is a second
  authorization path that drifts from REST the first time a controller
  changes. The SDK's stateless HTTP transport also opens a long-lived event
  stream on GET, accepts JSON-RPC batches (so one rate-limited request could
  run a hundred tool calls), and its zod-to-JSON-Schema step throws on
  `z.preprocess`, which linq's query schemas use.
- **Generating tools from the routes.** Hono has no route table to read, and
  a tool description is not a route summary: it says what to call first and
  what a field means to a model.

Silo (org-quicko/silo, decision D86) faced the same choice on the same stack
and settled it the way this ADR does.

## Decision

**`POST /api/mcp`, stateless Streamable HTTP, hand-written.** One JSON-RPC
message per POST, JSON responses only. No `Mcp-Session-Id`, no event stream,
no server-initiated messages; `GET` and `DELETE` answer 405; batches are
refused before any element runs. A notification or a client's response is
accepted with an empty 202 and never acted on.

**Both protocol eras, on one endpoint.** MCP `2026-07-28` (the *modern* era)
drops the `initialize` handshake: each request carries its revision and
client capabilities in `_meta`, and a client may ask `server/discover` first.
`2025-11-25` and `2025-06-18` (the *legacy* era) open with `initialize`.
Streamable HTTP is current in both; "legacy" names the protocol era, not the
transport. linq is dual-era, as the spec's compatibility rules describe:

- An `initialize` request, or one without modern `_meta`, is served the
  legacy way: `initialize`, `ping`, `tools/list`, `tools/call`; after
  `initialize` the `MCP-Protocol-Version` header is required, since a
  stateless server has no negotiated revision to fall back on.
- A request with modern `_meta`, or a `2026-07-28` version header, is
  served the modern way: `server/discover`, `tools/list`, `tools/call`. It
  must carry `_meta` `protocolVersion` and `clientCapabilities` (else
  `-32602`), name a modern revision (else `-32022`, listing every revision
  linq speaks), and send `MCP-Protocol-Version`, `Mcp-Method` and, on
  `tools/call`, `Mcp-Name` matching the body (else `-32020`), all HTTP 400.
  Every result carries `resultType: "complete"` and the server's identity in
  `_meta`; `tools/list` is `cacheScope: "private"` because it follows the
  key's claims. Errors carry an HTTP status (404 for an unknown method).

Supporting only the modern era would cut off every client still on the
handshake, and the spec gives a legacy client no way forward; supporting only
the legacy era makes modern clients fall back and label the server legacy.
linq's design was already the modern one (stateless, no sessions, 405 on
GET), so serving both costs one era check per request
(`utils/McpEraUtil.ts`).

**Every tool is a REST route.** `McpToolRunner` turns a tool call into a
request to `/api/v1/...` on the same Hono app, carrying only the caller's own
`Authorization` / `X-Api-Key` (and the MCP request's id, so both requests log
under one id). Authentication, the rate limit, `RequestUtil.parse`, the
controller's load-then-`authorize`, the service's cache invalidation and
Caddy sync, and `app.onError` all run as for any REST call. A tool can
therefore never be more permissive than its route. Each tool's path is a
fixed template whose ids are validated as UUIDs first, so no argument can
steer a call to a different route (`/links/purge` is a literal on the same
router as `/links/:id`). The route's 4xx is returned as a tool result with
`isError`, in the route's own words; every 5xx is masked.

**The key is the credential; OAuth is not offered.** The same API key as
REST, as a bearer header every MCP client can send. A 401 carries
`WWW-Authenticate: Bearer realm="linq"`.

**Discovery follows claims.** Each tool declares the one claim its route
checks (`restore_link` needs `archive Link`, as `PATCH status` does; QR code
writes need `update Link`). `tools/list` shows a key only the tools it may
use, and a call to any other is refused before dispatch. Read tools require
the matching `read` claim. REST reads of links, domains, QR codes, analytics
and visits do not check it today (every preset has every read), so this gate
is MCP's own and is evaluated against the key that authenticated the MCP
request; everything else is the route's, against the key it re-authenticates.

**Not exposed.** Purge of links or domains (irreversible: it destroys visits
and releases slugs; archive/restore is the reversible equivalent), key
management (minting returns a plaintext secret that would land in an LLM
transcript, and changing claims is privilege management), and domain writes
(they drive Caddy routes and TLS for real hostnames). These constrain the MCP
surface only: the same key keeps its REST access.

**Origin is checked first.** The MCP transport requires refusing an
unrecognised `Origin` (the DNS-rebinding guard). `mcpOrigin` runs on
`/api/mcp` before the `/api/*` CORS middleware, the body limit and
authentication, and answers 403 for any `Origin` not listed in
`LINQ_MCP_ALLOWED_ORIGINS` (empty by default). A request with no `Origin`,
which is every native client, passes. REST's open CORS (ADR 0006) is
unchanged.

**One rate-limit budget.** REST and MCP share one `limitByKey` instance: an
MCP message costs one unit, and a tool call one more at the route it reaches.

## Consequences

- A new or changed REST endpoint is one catalog entry from being a tool, and
  a tool that exists cannot disagree with its route about permissions,
  validation or side effects. The cost is that every tool call is two
  requests in-process, with two key lookups.
- A tool call costs two units of the key's per-minute budget. An agent that
  hits the limit gets a 429 tool result (with the retry delay) when the route
  refuses, or an HTTP 429 when the MCP request itself does.
- Tool input schemas are JSON-native (arrays, numbers) rather than the REST
  query's comma-separated strings, because `csvList` reads an array as "no
  filter". A filter value containing a comma is refused rather than split:
  the REST query cannot express it either.
- `list_visits` hands an agent visitor-controlled text (user agent, referer,
  the full incoming query, the destination chosen). Its description, and the
  server's instructions, say to treat that as data. `/api/v1/tags` and
  `/analytics/breakdown` gained an optional `limit` so the tools that read
  them are bounded.
- MCP resources, prompts, sessions and OAuth are not implemented. A browser
  client (an Inspector) needs its origin listed. A stdio bridge is a possible
  follow-up.
- The Client UI's Settings → AI agents builds each client's setup from the
  saved connection, in the browser, and stores nothing. Because the key is
  the principal, the page makes choosing it explicit: this connection's own,
  a pasted one, or one minted there for the agent alone.
- The official SDK is a dev dependency only, for an interop test; nothing at
  runtime depends on it.
