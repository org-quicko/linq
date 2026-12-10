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

Three designs were rejected:

- **Tools that call services directly.** Every tool would re-implement its
  controller: the load-before-authorize order, the claim checked, the cache
  invalidation, the error envelope. That is a second authorization path that
  drifts from REST the first time a controller changes.
- **Generating tools from the routes.** Hono has no route table to read, and
  a tool description is not a route summary: it says what to call first and
  what a field means to a model.
- **A hand-written protocol layer.** linq first implemented the transport and
  both eras itself, because the SDK it evaluated, `@modelcontextprotocol/sdk`
  1.x, stops at `2025-11-25`, opens an event stream on GET and converts zod
  with a step that throws on `z.preprocess`. Its successor,
  `@modelcontextprotocol/server` 2.x (stable since 2026-07-27), implements
  `2026-07-28` and dual-era serving, answers GET and DELETE 405 when
  stateless, and takes tool input schemas as JSON Schema, so no conversion
  step stands in the way. Owning the era rules, the `_meta`
  envelope ladder and the header checks by hand meant tracking every spec
  revision ourselves, for no behaviour linq needs to differ on.

Which transport serves the protocol is independent of how a tool runs: the
SDK hands linq a `tools/call`, and what linq does with it is the decision below.

## Decision

**`POST /api/mcp`, stateless Streamable HTTP, on the official SDK.** The
protocol is `@modelcontextprotocol/server`. One JSON-RPC message per POST,
JSON responses only. No `Mcp-Session-Id`, no event stream, no
server-initiated messages. A notification or a client's response is accepted
with an empty 202 and never acted on. Around the SDK, `McpController` keeps
four things the SDK would otherwise allow:

- **Batches are refused** (400, `-32600`) before the SDK sees the body,
  which would run up to a hundred elements: one rate-limited POST stays one
  message.
- **`GET` and `DELETE` answer 405** from linq's own route, so the SDK never
  sees a request that could open a stream.
- **`subscriptions/listen` is refused** (`maxSubscriptions: 0`): linq never
  emits notifications, so there is nothing to hold a stream open for.
- **Legacy replies are JSON.** The SDK's built-in legacy serving answers in
  SSE, so linq routes with the SDK's `isLegacyRequest` and serves a legacy
  request on a per-request stateless transport with `enableJsonResponse`.

**Both protocol eras, on one endpoint.** MCP `2026-07-28` (the *modern* era)
drops the `initialize` handshake: each request carries its revision and
client capabilities in `_meta`, and a client may ask `server/discover` first.
`2025-11-25` and `2025-06-18` (the *legacy* era) open with `initialize`.
Streamable HTTP is current in both; "legacy" names the protocol era, not the
transport. The SDK decides each request's era and enforces its rules: the
`_meta` envelope (`-32602`), header/body agreement for
`MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` (`-32020`), an
unsupported modern revision (`-32022`), `resultType` and the server's
identity in `_meta` on every modern result. linq sets what is its own to
set: the legacy revisions it negotiates and accepts in the header
(`MCP_PROTOCOL_VERSIONS`; the modern revisions are the SDK's own, whatever
that list says), the capabilities,
the instructions, and cache hints (`tools/list` is `cacheScope: "private"`
because it follows the key's claims; `server/discover` is `public`).

Supporting only the modern era would cut off every client still on the
handshake, and the spec gives a legacy client no way forward; supporting only
the legacy era makes modern clients fall back and label the server legacy.

**Errors never carry internals.** The SDK sends a handler's thrown error to
the client, message and data. Inside linq's two handlers, anything linq did
not throw deliberately (an unknown tool, `-32602`; invalid arguments under
`2025-06-18`, `-32602`) is logged once at error and answered as a bare `-32603
internal error`. A server that cannot be built, or a legacy request that
fails outside the handlers, is logged at error too and answered `500` with a
bare `-32603`. What the SDK reports through `onerror` mixes a client's
malformed traffic with its own failures, which linq cannot tell apart, so it
logs at warn, bounded; the SDK's other diagnostics log at debug. Nothing goes
to `console`.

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
- `@modelcontextprotocol/server` is a runtime dependency, pinned exactly; a
  new spec revision is an SDK upgrade, not linq code. The SDK builds a
  `Server` per request (its stateless model); `McpService.server` binds it to
  the calling key, and the tool descriptors are still computed once. Interop
  tests drive the endpoint with the v2 client pinned to `2026-07-28` and the
  v1 client on the legacy handshake.
- linq uses the SDK's low-level `Server`, which 2.5.0 marks deprecated in
  favour of `McpServer` "for advanced use cases" only. `McpServer` registers
  its own `tools/list` over registered tools and validates arguments itself,
  which would replace the per-key list and the route-identical refusals; an
  SDK upgrade that removes `Server` means revisiting this.
- Where the spec leaves room, the SDK's reading is linq's: `server/discover`
  and `-32022` list the modern revision only (legacy ones are reached through
  `initialize`); a legacy request without `MCP-Protocol-Version` is served; an
  unsupported legacy revision is a 400 naming the supported ones; a POST must
  be `application/json` (else 415) and, in the legacy era, accept both JSON
  and SSE (else 406); a method's own error (an unknown tool) answers HTTP 200.
