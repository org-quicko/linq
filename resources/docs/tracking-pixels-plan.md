# Tracking pixels implementation plan

Status: implemented on this branch; validation results are recorded below. Researched 2026-12-15.

Branch: `feature/tracking-pixels`, tracking `origin/feature/tracking-pixels`.
linq baseline: `15f2e022f3fffad9ae039710c870fe2633c2580a`.
Umami references below reflect `master` at research time, rather than a pinned release.

## Goal and scope

Create a named tracking pixel, copy its image URL or HTML snippet into an email
or external page, and inspect the image requests through linq's existing Visit
log and analytics. Each eligible GET records one Visit. HEAD records none.

V1 covers creation, listing, editing metadata, archive/restore/purge, snippet
copying, expiry and analytics. Recipient identities, unique viewers, open rates,
conversion attribution, JavaScript tracking and custom event properties are
outside this slice. Counts describe observed image requests; image blocking,
mail proxies, caching and automated fetches limit what they say about readers.

## What Umami does

- [`GET /p/:slug`](https://github.com/umami-software/umami/blob/master/src/app/%28collect%29/p/%5Bslug%5D/route.ts)
  resolves a nondeleted Pixel, optionally caching the lookup in Redis for a day.
  It sends the original headers and pixel ID, request URL and optional referrer
  to its shared collector. It returns a fixed transparent 1×1 GIF with
  `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache` and
  `Expires: 0`; unknown pixels return 404. The collector response is ignored.
- The [shared collector](https://github.com/umami-software/umami/blob/master/src/app/api/send/route.ts)
  records pixel events through the general analytics path, including normal bot
  checks and URL/UTM parsing. The pixel handler defines no special query protocol
  or per-request deduplication.
- The [schema](https://github.com/umami-software/umami/blob/master/prisma/schema.prisma)
  makes Pixel an independent resource with name, unique slug and user/team
  ownership. Its events and sessions use shared analytics tables.
- [Session collection](https://github.com/umami-software/umami/blob/master/src/lib/collection-session.ts)
  uses the source ID, IP, user agent and rotating salts. This is a material
  difference from linq: ADRs 0001 and 0010 preclude copying this identity and
  geolocation model. linq will retain ordinary Visit counts and its human/bot split.
- The [official Pixels guide](https://docs.umami.is/docs/pixels) documents the
  flow: Pixels → Add pixel → Save → copy markup into HTML email or an external
  page. The [management API](https://github.com/umami-software/umami/blob/master/src/app/api/pixels/route.ts)
  and [per-pixel API](https://github.com/umami-software/umami/blob/master/src/app/api/pixels/%5BpixelId%5D/route.ts)
  provide authenticated management. linq should follow its own roles and lifecycle.

## Recommended linq design

Make a Pixel a third Link type, `pixel`, alongside `redirect` and `tree`.
Its public URL is the ordinary domain-and-slug URL, such as
`https://link.example.com/newsletter-december`. An image URL needs no `.gif`
extension when the response has the correct content type.

This follows ADR 0024's existing pattern of a Link serving a different response.
It reuses domain-scoped slug uniqueness, immutable addresses, permission machinery,
tags, expiry, cache invalidation, Visit foreign keys, trigger-maintained totals
and lifecycle operations. A separate Pixel table would require another resource
reference throughout the Visit and rollup model. No pixel-specific settings
justify a side table in V1.

Shared storage does not imply shared claims. Authorization subjects are `Link`
for redirects, `LinkTree` for trees and `Pixel` for pixels. Each subject has
independent `read`, `create`, `update`, `archive`, `restore` and `purge` claims.
A grant on one subject never implies a grant on either of the others.

This is a proposed architectural choice. Record the trade-off in a new ADR when
implementation starts; update the glossary then to define Pixel and broaden Link.

## Implementation sequence

### 1. Shared contract and migration

- Add `pixel` to `LINK_TYPES` and move that general constant out of
  `LinkTreeConstant.ts` into an appropriately named shared constant file.
- Add a strict pixel-create schema: domain, optional slug, required name,
  optional description/tags/expiry. Keep `POST /links` creating redirects by
  default. Add `POST /api/v1/pixels` for pixel creation; ordinary Link read,
  list, patch and lifecycle endpoints continue to manage the resulting Link.
- Add `type=pixel` to list/count contracts while keeping the current default
  `type=redirect`. Keep type, domain and slug immutable on update.
- Add the next available frozen migration (currently `0019_tracking_pixels.ts`)
  to extend the PostgreSQL enum. Verify the existing
  `links_destination_by_type` constraint still enforces null destinations for
  nonredirect types. Do not rewrite baseline migrations or backfill Visits.
  Avoid using the new enum value in the transaction that adds it.
- Migrate a PostgreSQL database and run `bun run db:codegen`; refresh the SQL
  schema snapshot. Verify both fresh installation and upgrade from migration 0018.

### 2. Management rules and compatibility

- Reuse Link allocation and cache invalidation through a small pixel service
  and route/controller, rather than duplicating domain/slug/lifecycle queries.
  Use independent subjects and enforcement as described below. Public image
  loads need no API key.
- Generalize redirect-only guards in `LinkService`: pixels cannot acquire a
  destination, rules, forwarding settings or destination metadata refresh.
  Keep pixels unlisted from the public `/llms.txt` catalogue in V1.
- Audit all two-type assumptions in schemas, converters, resolved targets,
  controllers and clients. `LinkTreeService` currently rejects trees as Item
  targets; change that test to positively require redirect Links so pixels
  cannot become visible Link Tree buttons. Apply the same eligibility rule to
  QR creation: reject Pixels while preserving established Link Tree QR support.
- Preserve existing redirect/tree response shapes and defaults. Claims change
  deliberately: update REST and MCP authorization together, including the claims
  that control tool discovery. Any pixel tool added later must dispatch through
  REST per ADR 0023.

#### Separate claims for each resource

| Resource | Stored type | Claim subject |
| --- | --- | --- |
| Redirect Link | `redirect` | `Link` |
| Link Tree | `tree` | `LinkTree` |
| Tracking Pixel | `pixel` | `Pixel` |

- Extend shared claim subjects, validation, ability types, presets, CLI and Keys
  UI. Keep concrete claims persisted per ADR 0017. Viewer presets read all three;
  editor presets additionally create/update all three; admin presets additionally
  archive/restore/purge all three. Custom keys can select any subset independently.
- Resolve the subject from the stored type for every ID-based operation, including
  generic `/links/:id` reads, patches, archive/restore and purge. A caller cannot
  bypass `Pixel` or `LinkTree` checks by using a `/links` URL. Use `archive` for
  archiving, `restore` for restoring, and `update` for metadata; a combined request
  must satisfy every action it performs.
- Authorize create against the resource being created. Link Tree creates/updates
  that turn URL Items into redirect Links additionally require `create Link`.
  Selecting existing redirect Links requires `read Link`; `create LinkTree`
  alone must not create redirect Links as a side effect.
- Scope list/count/tag queries to resource types the key can read before counting,
  sorting and pagination. Mixed lists and archives return only authorized types.
  Explicit requests for an unauthorized type return 403. Bulk purge must be scoped
  to subjects with `purge` grants; never authorize an unrestricted purge through
  a single `purge Link` check.
- Keep `Analytics` and `Visit` as separate claims. Resource-specific analytics and
  Visit queries also require `read` on the referenced resource's actual subject.
  Apply the same resource visibility to mixed Visit and aggregate queries so
  omitting a Link ID cannot expose an unauthorized type. Preserve the established
  policy for orphan Visits, which have no Link subject. Apply visibility in SQL
  before aggregation; reuse rollups with a type-scoped Link subquery or join and
  verify its query plan rather than filtering results in the client.
- Gate navigation, badges, pickers, forms, lifecycle controls and MCP tools with
  the matching subject. Update generic `can.createLink`/`editLink` helpers or their
  callers so tree and pixel screens cannot accidentally ask about `Link`.
- Migration: preserve previously granted capabilities by copying each persisted
  `Link` action among these six actions to both `LinkTree` and `Pixel`, without
  duplicates. Keep the original `Link` grants, so existing keys reach all three
  types as before; operators narrow keys afterwards. Updating preset constants alone does not migrate
  stored claims. Document this policy and its rollback guarantees in the ADR,
  as required by ADR 0017 for a key-preserving migration; retain key hashes and
  unrelated claims. This changes ADR 0024's shared-claims assumption explicitly.

### 3. Public image response and Visit collection

- Add a pixel response branch in `RedirectController`, after domain/Link
  resolution and expiry checks, before Link Tree/rule/preview behavior.
  Reuse `RedirectService` and its existing cached target.
- Return fixed transparent 1×1 GIF bytes, `Content-Type: image/gif`, correct
  content length and Umami's no-cache headers. Do not emit cookies, redirects
  or OG HTML for active pixels, including preview crawler requests.
- On GET, pass one ordinary Visit to `VisitService.record`: pixel Link ID,
  domain, slug, null destination, query parameters, optional referrer and
  existing user-agent classification. HEAD returns headers without recording.
  Do not read IPs or add sessions, fingerprints or geolocation.
- Continue to use the bounded fire-and-forget VisitPipeline. Insert failures
  and capacity drops must not break the image response. Optional Redis remains
  optional; no external collection service is required.
- Retain existing behavior for unknown/archived/expired slugs and archived
  domains, including orphan Visits and configured domain fallbacks. Document
  that an inactive pixel can therefore cease returning an image. Preserve slug
  reservation until purge and test expiry while a target is cached.

### 4. Client UI and analytics

- Add a Pixels navigation entry and list, with domain/tag/search filters,
  counts and claim-gated creation/edit/lifecycle actions using existing patterns.
  Add an RTK Query create mutation and reuse Link cache invalidation.
- Show image URL and an escaped, copyable HTML snippet, for example:
  `<img src="https://link.example.com/newsletter-december" width="1" height="1" alt="">`.
  Build it from the selected Domain, never the Client UI origin or API key.
  Do not render a live pixel preview in management screens, which would count
  the operator's preview as traffic.
- Link pixel details to analytics/Visit views filtered by its Link ID. Existing
  `visits`, `visit_counts` and `visit_days` can provide these reads without new
  tracking tables; queries must enforce the resource visibility described above.
  Retain both human and bot counts; classification is not proof of a reader.
- Explicitly label aggregate totals as Visits: domain/server totals include
  pixel Visits, as they already include Link Tree views. Show pixel resources
  correctly in shared pickers, archives and detail navigation; keep redirect
  lists and destination selectors restricted to their applicable types.
  A separate dashboard-wide type filter is outside V1.

### 5. Validation and documentation

- Add meaningful tests for GIF bytes/headers, GET versus HEAD, repeated GETs,
  missing referrer, bots, query/UTM fields, expiry on a cache hit, archive/restore,
  unknown hosts/slugs and domain fallbacks. Flush the VisitPipeline before
  asserting persisted Visits and rollups.
- Cover a claim matrix for each subject/action, with keys restricted to one type,
  denied neighboring types, generic-route bypass attempts, scoped counts/tags,
  aggregates and Visit reads, bulk purge, Link Tree side effects and migrated
  keys. Verify mixed status/metadata patches require both claims and that merely
  changing presets never changes stored key grants.
- Cover cross-type payload rejection, immutable addresses, slug
  collisions, Item/QR eligibility, purge cascades and redirect/tree regressions.
  Test the migration on PGlite and PostgreSQL, particularly enum transaction
  behavior. Cover snippet escaping and absence of credentials in copied markup.
- Run focused tests, the complete suites, typecheck, lint and client build,
  sequentially as AGENTS.md requires. Manually exercise create → copy → image
  load → analytics → archive/restore, including standalone Client UI and app-host
  deployments. No extra database fixture load is necessary for this slice.
- Update OpenAPI, the glossary, architecture/repo map and published docs, following
  `docs/AGENTS.md` for that last part. Include the HTML example and explain proxy
  caching, image blocking, bot counts, aggregate semantics and inactive behavior.

## Completion criteria

An editor can create a pixel and copy its snippet. An external image GET returns
a valid transparent GIF and eventually contributes exactly one Visit when the
pipeline accepts it. HEAD contributes none. Pixel analytics and lifecycle work
through the existing mechanisms, and redirect Links and Link Trees retain their
existing public behavior. Management requires the matching `Link`, `LinkTree`
or `Pixel` claims across REST, MCP and the Client UI, including shared endpoints
and aggregates. Tracking remains usable without Redis or Caddy. No claim of
unique viewers or verified email opens appears in the UI or documentation.
