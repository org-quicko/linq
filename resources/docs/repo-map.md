# Repo map

Where everything lives. The pieces and how they fit are in
[ARCHITECTURE.md](ARCHITECTURE.md).

## The workspace

```
feature-linq/
├─ apps/
│  ├─ server/     @linq/server — Hono API, redirect handler, CLI
│  └─ client/     @linq/client — the Next.js Client UI, exported static
├─ packages/
│  └─ shared/     @linq/shared — zod schemas, types and permission rules both apps import
├─ resources/
│  ├─ docs/       architecture, this map, and adr/: decisions that are hard to reverse, and why
│  ├─ sql/        the schema as a pg_dump, kept in sync with the migrations
│  └─ openapi/    the HTTP API spec, kept in sync with the code
├─ docker/        deployment shapes
├─ logo/          wordmark for the README, light and dark (the app's copies are in apps/client/assets)
└─ .agents/       skills: step-by-step procedures for agents working here
```

One Bun workspace (`workspaces: ["apps/*", "packages/*"]`), one `bun.lock`.
`tsconfig.json` covers `packages/shared` and `apps/server`; `apps/client` is
a separate Next.js project with its own config. `bun run typecheck` runs
`tsc -b --force` across both.

## Root files

| Path | What it is |
|------|------------|
| `package.json` | Workspace root. Delegates every script (`dev`, `test`, `db:migrate`, `db:codegen`, …) to the member that owns it via `bun --filter` |
| `AGENTS.md` | What isn't obvious from the code: running it, Redis/Caddy's fail-loud behaviour, docs conventions |
| `CLAUDE.md` | Points Claude at `AGENTS.md` and `.agents/skills/` |
| `GLOSSARY.md` | The domain glossary — terms only, no implementation |
| `README.md` | Local setup, Docker, deploying the Client UI |
| `biome.json` | Lint/format config (`bun run lint` / `format`) |
| `.env.example` | Every environment variable, with a comment; `config.ts` is the schema that actually enforces them |

## `apps/server/src/`

Layered `routes → controllers → services`, with clients of external systems in
`clients/`. A route file is a function (`linkRoutes(linkService)`, …) that
builds its controller once and maps each path to a controller method. A
controller class has one arrow-function property per endpoint taking a Hono
`Context`: it validates with `RequestUtil.parse`, loads what the permission question
needs, calls `authorize`, and calls its service. A service class holds every
query, business rule and side effect (cache invalidation, Caddy sync).
`createApp` builds every service and controller exactly once and injects them
through constructors; a service that needs another service gets that same
instance. Only `principal` rides on the request context. Every conversion from
one shape to another (a database row to its API type, and so on) lives in
`converters/`. `converters/`, `utils/`, `clients/`, `libs/`, `middleware/`, `telemetry/`,
`routes/`, `controllers/` and `services/` each export through an `index.ts`
barrel.

Inside any class (services, controllers, clients, the visit exporter, utils), a
helper only that class uses is a `private` method (`private static` when it
reads no instance state), placed after every public method; not a
module-level function.

```
apps/server/src/
├─ main.ts  app.ts  bootstrap.ts  config.ts
├─ routes/        AdminRoute AnalyticsRoute DomainRoute KeyRoute LinkRoute LinkTreeRoute LlmsRoute McpRoute QrCodeRoute RedirectRoute VisitRoute
├─ controllers/   AnalyticsController ApiKeyController DomainController LinkController LinkTreeController LlmsController McpController QrCodeController RedirectController VisitController
├─ services/      AnalyticsService ApiKeyService DomainService LinkService LinkTreeService LlmsService McpService QrCodeService RedirectService RuleService VisitService
├─ mcp/           McpToolCatalog McpToolRunner
│                 tools/ AccountTools AnalyticsTools DomainTools LinkTools LinkTreeTools QrCodeTools McpToolSchema
├─ adapters/      cache/ CacheAdapter {Redis,Memory,Noop}CacheAdapter
│                 caddy/ CaddyAdapter {AdminApi,Noop}CaddyAdapter
│                 linkMetadata/ LinkMetadataAdapter {Html,Noop}LinkMetadataAdapter
│                 decorators/ GuardedCache GuardedCaddy GuardedLinkMetadata
├─ telemetry/     visits/ VisitPipeline VisitTableExporter
├─ clients/       CaddyClient LinkMetadataClient
├─ middleware/    authenticate authorize bearerChallenge mcpOrigin rateLimit requestLogger
├─ converters/    one folder per resource
├─ utils/         one static class per file
├─ libs/          logger errors
├─ db/            db.ts index.ts migrations/ migrate.ts types.generated.ts
├─ cli/           createKey migrate codegen
└─ types/         pino-roll.d.ts
```

| Path | What it holds |
|------|----------------|
| `main.ts` | Boot sequence: config → logger → db → migrations → Caddy → bootstrap → cache/metadata/visit pipeline → app → listen. Owns shutdown draining (`visitPipeline.flush()`) |
| `app.ts` | `createApp`: builds every service and controller once, guards the clients, the error envelope, the MCP Origin check, CORS/body limit, `/api/v1` and `/api/mcp` (sharing one rate limiter), robots.txt, llms.txt, the Client UI, and the catch-all redirect, in the order that keeps the catch-all from shadowing anything reserved. Returns the app |
| `bootstrap.ts` | Boot steps before `createApp`: first-boot admin key mint and default-domain seed, each gated on its table being empty (it builds its own `ApiKeyService`), then the Caddy reconcile on every boot |
| `config.ts` | The zod schema for every `LINQ_*`/`DATABASE_URL` env var; exits the process on a bad one. |
| `routes/` | One function per resource returning its Hono sub-app(s): `analyticsRoutes`, `domainRoutes`, `keyRoutes` (`/keys` and `/me`), `linkTreeRoutes` (`/link-trees`: create, read, update; listing and archiving stay on `/links`), `linkRoutes` (`/links`, its `/:id/rules`, and `/tags`), `qrCodeRoutes`, `visitRoutes`, `llmsRoutes` (`GET /llms.txt`, see `resources/docs/adr/0013`), `mcpRoutes` (`POST /api/mcp`; `GET`/`DELETE` 405), `redirectRoutes` (the catch-all hot-path redirect and link-preview OG page). `AdminRoute`'s `mountAdmin` stays a plain function: it is static-file wiring (the exported Client UI at `LINQ_CLIENT_BASE_PATH`, path-traversal-checked, only on `LINQ_APP_HOST` when that is set) with no service behind it |
| `controllers/` | One class per resource, one arrow-function property per endpoint taking a Hono `Context`: `AnalyticsController`, `ApiKeyController` (keys and `/me`), `DomainController`, `LinkTreeController`, `LinkController` (links, their rules, tags), `LlmsController`, `McpController` (the MCP transport over the official SDK: one JSON-RPC message per POST, each era routed to its SDK handler), `QrCodeController`, `RedirectController`, `VisitController` |
| `services/` | Business rules and Kysely queries, classes taking their dependencies in the constructor: `ApiKeyService` (mint, look up by token, CRUD), `LinkService` (links, tags, rules, slug generation, cache invalidation), `DomainService` (domains, the archive lock, cache and Caddy sync), `RuleService` (rule storage, bound to a db or a transaction: `new RuleService(tx)`), `LinkTreeService` (Link Trees, their page settings and ordered Items; URL Items become short links in the same transaction), `RedirectService` (domain/target resolution, read through the cache), `VisitService` (fire-and-forget `record` through the injected `VisitPipeline`, the raw-log list), `AnalyticsService` (rollup vs. raw-log reads), `QrCodeService`, `LlmsService`, `McpService` (builds the SDK `Server` for one caller: `tools/list` filtered by claims, `tools/call` with the claim gate and input check before a tool is dispatched) |
| `converters/` | One folder per resource (`link/`, `linkTree/`, `domain/`, `apiKey/`, `rule/`, `qrCode/`, `visit/`, `analytics/`, `redirect/`, `llms/`, `mcp/`), one class per file with the same name, e.g. `link/LinkJoinedRowToLinkConverter.ts`. Instance `convertFrom` and `convertTo` methods cover only the directions needed. |
| `utils/` | Helpers, one static class per file, named like the file, with only `static` methods (call them as `SlugUtil.generateSlug(...)`): `UrlUtil` (`shortUrl`, `clientPath`, `isAppHost`, `mergeQueryParams`), `SlugUtil` (`generateSlug`, `isReservedSlug`), `FilterUtil` (link, QR code and visit list filters), `DateTimeUtil`, `CacheKeyUtil`, `HtmlUtil`, `MarkdownUtil`, `HashUtil`, `RuleMatchUtil`, `UserAgentUtil` (bot, preview-crawler, platform, OS and browser detection), `RequestUtil` (`parse`: reads a request's `json` body, `query` or `param`s exactly as Hono's validator does, malformed-JSON 400 included, and validates it with zod in linq's error envelope). None touches the database; only `RequestUtil` reads a Hono `Context` |
| `middleware/` | `authenticate.ts` (`authenticate(apiKeyService)`: resolves the key and sets `c.var.principal`, which is typed globally here), `authorize.ts` (`authorize`), `rateLimit.ts` (per-key limit), `mcpOrigin.ts` (`/api/mcp`'s Origin allow-list, ahead of CORS), `bearerChallenge.ts` (adds `WWW-Authenticate` to a wrapped middleware's 401), `requestLogger.ts` (`requestLogger(clientBasePath)`: the request/response log pair and the per-request async logging scope) |
| `adapters/` | linq's ports implemented over clients. Services depend on adapters, never on a client directly. `cache/`: the `Cache` port with `CacheAdapter.start` and `CacheAdapter.readThrough`, and one adapter per backend: `RedisCacheAdapter` (owns Bun's native `RedisClient`), `MemoryCacheAdapter`, `NoopCacheAdapter`; see `resources/docs/adr/0009`. `caddy/`: the `Caddy` port with `CaddyAdapter.start`, `AdminApiCaddyAdapter` (a domain as a reverse-proxy route, over `CaddyClient`) and `NoopCaddyAdapter`; see `resources/docs/adr/0012`. `linkMetadata/`: the `MetadataFetcher` port with `LinkMetadataAdapter.start`, `HtmlLinkMetadataAdapter` (title, description and icon parsed from the page, over `LinkMetadataClient`) and `NoopLinkMetadataAdapter`; see `resources/docs/adr/0014`. Each adapter builds its own client. `decorators/` holds `GuardedCache`, `GuardedCaddy` and `GuardedLinkMetadata`, which wrap the ports with shared failure-handling policy |
| `mcp/` | The MCP tool surface (see `resources/docs/adr/0023`). `McpToolCatalog` (every tool by name, its JSON Schema computed once, `listFor(ability)` filtering by claims), `McpToolRunner` (a tool call as a request to its `/api/v1` route on the same app, with the caller's key; owns the `RouteResponseToMcpToolResultConverter`). `tools/`: one static class per area (`AccountTools`, `DomainTools`, `LinkTools`, `LinkTreeTools`, `QrCodeTools`, `AnalyticsTools`), each tool a name, model-facing description, strict zod input, required claim and route mapping; `McpToolSchema` holds the shared input fragments. Tool input schemas live here rather than in `packages/shared` because they are the server's MCP wire contract, not something the Client UI reads. `McpService` (the SDK server per caller) and `McpController` (transport) sit in their usual folders; the protocol itself is `@modelcontextprotocol/server` |
| `telemetry/` | OpenTelemetry, one folder per source. `visits/`: `VisitPipeline` (the `linq.visits` logger, the `LINQ_VISIT_MAX_PENDING` cap, `record`, `flush`) and `VisitTableExporter` (the log exporter whose export is the `visits` insert); see `resources/docs/adr/0022` |
| `clients/` | Raw clients of external systems; adapters build and wrap them. `CaddyClient.ts` (Caddy's admin API: add a route, delete by `@id`; only `AdminApiCaddyAdapter` uses it), `LinkMetadataClient.ts` (a destination's HTML, fetched behind the SSRF guard; only `HtmlLinkMetadataAdapter` uses it) |
| `libs/` | `logger.ts` (pino, `Logger.forRequest()`, `@Log()`, secret scrubbing) and `errors.ts` (`HttpError`, Hono's `HTTPException` rendering linq's error envelope) |
| `db/` | `db.ts` (the process's Kysely `db` instance and injected `Db` type), `index.ts` (barrel exports), `migrations/` (ordered Kysely migrations), `types.generated.ts` (Kysely query types), `migrate.ts` (runs migrations in `LINQ_DB_SCHEMA` at boot) |
| `cli/` | `createKey.ts` (`bun run key:create`, mints a key without a restart through `ApiKeyService.create`), `migrate.ts`, `codegen.ts` |
| `types/` | Ambient declarations for untyped dependencies (`pino-roll.d.ts`) |

## `apps/client/`

| Path | What it holds |
|------|----------------|
| `app/` | Next.js App Router pages, one directory per route: `overview/`, `link-trees/`, `links/` (+ `new/`, `detail/`, `trash/`), `domains/` (+ `trash/`), `orphans/`, `visits/`, `analytics/`, `archives/`, `settings/` (+ `domains/`, `keys/`, `agents/`: connect an MCP client), `dev/components/` (a component playground) |
| `components/` | Feature components (`link-form-dialog.tsx`, `rules-editor.tsx`, `qr-form-dialog.tsx`, `server-switcher.tsx`, `server-form.tsx`, `agent-setup.tsx`, …); `patterns/` for reusable page-building blocks (`row-card`, `stat-card`, `page-header`, `empty-state`, `domain-picker`, …); `ui/` for the shadcn-derived primitives |
| `lib/api.ts` | The one fetch call site — attaches the active server's key, normalizes a 401 into "disconnect and redirect" |
| `lib/servers.ts` | The saved-servers `localStorage` model: list, active, probe (health + `/me` check before saving), legacy single-key migration. See `resources/docs/adr/0006` |
| `lib/store/` | Redux Toolkit: `index.ts` wires the store, `api.ts` the RTK Query base, one file per resource (`domains.ts`, `links.ts`, `link-trees.ts`, `keys.ts`, `qr-codes.ts`, `stats.ts`) |
| `lib/agents.ts` | The per-client MCP setup (Claude Code command, Codex TOML, Cursor JSON and install link, Claude Desktop `mcp-remote` config) built from the saved server; never stored |
| `lib/hooks.ts`, `lib/qr.ts`, `lib/base-path.ts`, `lib/utils.ts` | Shared client-only helpers — hooks, QR rendering, the build-time base-path prefixer for `next/link`-bypassing redirects, misc |
| `test/` | Client-side unit tests, mirroring `lib/` |

## `packages/shared/src/`

Four folders, one PascalCase file per area, each with an `index.ts` barrel;
`src/index.ts` re-exports all four. Both apps import only from
`"@linq/shared"`, never a deep path. Nothing here imports from either app.

| Path | What it holds |
|------|----------------|
| `constants/` | Fixed vocabularies and limits, `<Area>Constant.ts`: `LinkTreeConstant` (`LINK_TYPES`, `LINK_TREE_ACCENTS`, `LINK_TREE_MAX_ITEMS`, …), `SlugConstant` (`RESERVED_SLUGS`, `SLUG_PATTERN`), `PlatformConstant` (`PLATFORMS`), `QrCodeConstant` (`QR_PATTERNS`), `AnalyticsConstant` (`ANALYTICS_*`, `NOT_RECORDED`, `MAX_RANGE_DAYS`), `VisitConstant` (`BOT_CLASSIFICATION_REASONS`), `ResourceConstant` (`RESOURCE_STATUSES`), `PermissionConstant` (`ACTIONS`, `SUBJECTS`, `PRESETS`, `claimsForPreset`), `ErrorConstant` (`ERROR_STATUS`), `McpConstant` (`MCP_PROTOCOL_VERSIONS`) |
| `schemas/` | Every zod schema and schema builder, `<Area>Schema.ts`: `LinkSchema`, `LinkTreeSchema`, `DomainSchema`, `ApiKeySchema`, `QrCodeSchema`, `RuleSchema`, `VisitSchema`, `AnalyticsSchema`, `PermissionSchema` (claim/action/subject/preset), `CommonSchema` (`uuidSchema`, `slugSchema`, `urlSchema`, `hostSchema`, `tagSchema`, `paginationSchema`, `csvList`, `platformSchema`, `resourceStatusSchema`) |
| `types/` | Every type, `<Area>Type.ts`: API responses, request bodies (`z.infer` of a schema), database rows, plus `CommonType` (`Platform`, `Os`, `Browser`, `Pagination`, `Page`, `ResourceStatus`), `PermissionType` (`Action`, `Subject`, `Claim`, `AppAbility`, `KeyPreset`, `Actor`, `Principal`), `ErrorType` (`ErrorCode`, `ErrorBody`), `McpType` (`McpTool`, `McpToolDescriptor`, `McpToolResult`, `McpCaller`) |
| `utils/` | Shared logic, one static class per file like the server's: `PermissionUtil` (`defineAbility`, `can`, `claimsEqual`, `presetForClaims`, `resolveClaims` — what both `middleware/authorize.ts` on the server and the Client UI's gating read), `LinkUtil` (`destinationTitle`), `LinkTreeUtil` (`renderPage`, the one Link Tree page renderer the server serves and the Client UI previews; `contrastText`, `contrastRatio`) |

Imports flow one way: `schemas` read `constants`; `types` read both (type-only);
`utils` may read any of them.

## `resources/`

| Path | What it is |
|------|------------|
| `sql/schema.sql` | The schema as `pg_dump --schema-only` output. Loads into any PostgreSQL, imports into ERD tools (pgAdmin, DBeaver, DataGrip, dbdiagram) |
| `openapi/openapi.json` | The HTTP API as OpenAPI |
| `docs/ARCHITECTURE.md` | How the pieces fit together today, with flow diagrams for boot, auth and the redirect hot path |
| `docs/repo-map.md` | This file |
| `docs/adr/000N-*.md` | One decision per file, numbered sequentially |

## Deployment

| Path | What it is |
|------|------------|
| `docker/dockerfiles/` | `Dockerfile`, the one published image: server + built Client UI, UI at `/` for `LINQ_APP_HOST` by default, or at a build-time `LINQ_CLIENT_BASE_PATH` such as `/home` |
| `docker/examples/dockerfiles/` | `Dockerfile.server` (server only, configured UI path 404s), `Dockerfile.client` (standalone client build), and `caddy/`, the Caddy config template the Caddy compose files mount (see `resources/docs/adr/0012`) |
| `docker/examples/docker-compose/` | One compose file per deployment shape — bundled or external Postgres, with or without Redis/Caddy, client served together or standalone, or on an app host of its own (`11-app-host.yml`) |

## Agent tooling

`.agents/skills/` holds the skills: `linq-dev` (start the dev environment),
`linq-db-migration` (add and verify a Kysely migration), `linq-adr` (write a
new ADR), `linq-backend` (add or change an `apps/server` API resource),
`linq-frontend` (add or change an `apps/client` UI feature).

## Tracking Pixels

- `packages/shared/src/{constants/LinkConstant,schemas/PixelSchema,types/PixelType}.ts`: pixel type and create contract; PermissionUtil maps stored type to its own subject.
- `apps/server/src/{routes/PixelRoute,controllers/PixelController,services/PixelService}.ts`: creation; shared Link routes manage metadata/lifecycle. RedirectController serves the GIF through the normal VisitPipeline.
- Migrations `0019_tracking_pixels` and `0020_resource_claims`: enum addition and existing-key tree claim preservation.
- `apps/client/app/pixels/page.tsx`, `components/pixel-form-dialog.tsx`, `lib/store/pixels.ts`: management and embed code. `components/claim-editor.tsx`: independent custom grants in Settings.
- `apps/server/test/pixels.test.ts`: image behavior, resource isolation and lifecycle; `apps/client/test/pixels.test.ts`: escaped image markup.
- `resources/docs/adr/0025-pixels-share-links-but-resource-claims-are-independent.md`: model, access boundary and migration trade-off.
