# 0025 – Pixels share Links, but resource claims are independent

**Status**: accepted · 2026-12-15.

Extends [0024](./0024-a-link-tree-is-a-link-that-serves-a-page.md) and
[0017](./0017-casl-evaluates-api-key-claims.md). Supersedes 0024's use of `Link`
claims for Link Trees.

## Context

HTML emails and external pages can load images without running JavaScript. A
stable image address lets their operators count those requests through linq.
Umami implements a separate Pixel resource whose public GIF endpoint feeds its
shared analytics collector. linq already has a domain-scoped address, lifecycle,
Visit foreign key and rollups on Links. A separate Pixel table would force a
second resource reference through that high-volume model.

Sharing the Link table must not grant a key equal control over redirects, trees
and pixels. Operators need independent capabilities for each. Existing keys
persist expanded claims, so editing preset constants alone cannot preserve
their previously available Link Tree operations.

## Decision

A Pixel is a Link with `type=pixel` and no destination. It shares domain/slug
allocation, expiry, tags, cache invalidation, Visits and archive-before-purge
behavior. GET returns a fixed transparent GIF with caching disabled, records
through the existing bounded VisitPipeline, and never waits for Visit inserts.
HEAD does not record. Inactive pixels follow existing orphan/fallback behavior.

Authorization uses three subjects: `Link` for redirects, `LinkTree` for trees,
and `Pixel` for pixels. Each supports independent read/create/update/archive/
restore/purge claims. Controllers derive the subject from stored type for generic
ID routes. Status and metadata in one patch require both applicable actions.
Lists, tags, counts, bulk purge and analytics scope types in SQL. Analytics and
Visit reads also require their own read claims. Orphan Visits retain their
existing analytics/Visit policy. Tree URL Items additionally require create
Link, and selecting an existing Link requires read Link.

Migration 0019 adds the enum value without using it inside that transaction.
Migration 0020 copies each existing Link action from these six actions to both
LinkTree and Pixel, skipping duplicates, so every key keeps the same reach across
all three resource types. Existing Link claims, key hashes and unrelated claims
stay intact. New presets include all three subjects.

The source model remains unowned. No cookies, IPs, unique-viewer fingerprints,
sessions or geolocation are introduced (ADRs 0001 and 0010). Bots are retained
and classified through the same pipeline as other Visits.

## Consequences

- Pixel totals are observed image requests, not proof of human reading or an
  email open rate. Mail proxies, blocked images and automated fetches affect them.
- A custom key can administer only one resource type even when it uses shared
  routes. Shared tables and aggregate queries now require explicit type scoping.
- Existing preset keys match their new preset definitions after upgrade, since
  every Link action they held is copied to both new subjects. Operators who want
  a key restricted to one resource type narrow its claims after upgrade.
- Back up `api_keys` before deployment. Forward migrations preserve secrets and
  carry each key's Link access over to trees and pixels. Rolling back application
  code after keys have been edited requires restoring the old claims snapshot:
  removing LinkTree or Pixel grants would discard subsequent edits, while
  converting them to Link would broaden access.
  The enum addition can remain unused during rollback. Never automatically map
  new tree/pixel grants to Link grants.
- Existing tree QR codes remain supported; new pixels cannot have QR codes or
  appear as Items. Pixels are excluded from the public llms.txt catalogue.
- Cached targets remain compatible with old redirect/tree data. Deploy the new
  client and server together to expose the new subject controls consistently.
