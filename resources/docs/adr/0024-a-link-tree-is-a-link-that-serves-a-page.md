# 0024 – A Link Tree is a Link that serves a page

**Status**: accepted · 2026-11-27.

## Context

People wanted one short link for a profile page that lists their other links,
in the style of social-media link-in-bio pages. Until now the redirect host only
ever answered with a 302, an OG preview for crawlers, or a 404. A Link Tree page
has to live on a shortening Domain, at a Slug, with the same reservation,
archive and purge rules as any short link, and its views have to show up in
Analytics like any other Visit.

The obvious alternatives were a separate `trees` resource with its own slug
space, or Items as free-form URLs stored on the tree.

## Decision

A Link Tree is a row in `links` with `type = 'tree'`. The `link_type` enum
(`redirect`, `tree`) is new; `destination` became nullable, and the
`links_destination_by_type` check keeps it set for exactly the redirect Links.
The page's title and description are the Link's own `name` and `description`.
Only its look (`image_url`, `appearance`, `accent`, `button_style`) lives in
`link_trees`, keyed by `link_id`.

Items live in `link_tree_items`: an ordered label plus a target `link_id`, which
must be an active redirect Link on the tree's own Domain. A Link Tree can never
be an Item's target. An Item given as a URL becomes a normal short Link, created
in the same transaction as the tree, so it appears in Short links and has its
own analytics.

The redirect handler serves a tree's page itself. `ResolvedTarget` carries the
whole page (`type` and `tree`), so a cache hit renders it with no query, just
as rules ride inside a redirect's entry. Item URLs are root-relative (`/slug`),
because an Item always shares the tree's host. Each cached Item keeps its target's
expiry, and the handler drops lapsed Items at render time, because no mutation
arrives to clear the entry when an expiry passes. Any write to a Link (edit,
archive, restore, purge) also clears the cached page of every tree that lists it.

The page is one self-contained document from `LinkTreeUtil.renderPage` in
`@linq/shared`, with no script, no external stylesheet and no font request. It is
served under `default-src 'none'` with only inline style and images allowed. The
Client UI renders the same function into a sandboxed iframe for its preview,
so the preview cannot drift from the live page.

A page view is a Visit on the tree's Link, with no Destination. Clicks on Items
are Visits on the Items' own Links. Analytics filters a tree exactly as it
filters any Link, by `link_id`.

## Consequences

Everything a Link already has comes for free: the Slug rules, archive before
purge (ADR 0002), unowned Links and the `can.*` permissions (ADRs 0016, 0017),
tags, QR codes and the Analytics link filter. `GET /links` and `/links/count`
take `type`, defaulting to `redirect` so callers from before Link Trees see what
they always saw. Archives asks for `type=all`.

Analytics counts a tree's page views only. It does not credit an Item click to
the tree it came from. That would need a new attribution column on `visits` and
a change to the rollup (ADR 0007), so it was left out on purpose. An Item click
carries the tree's host as its referer, which is the only trace of the path.

The hot path now returns HTML for one Link type, and a tree's cached entry grows
with its Items. `LINK_TREE_MAX_ITEMS` (50) bounds that. A redirect-only field
(`destination`, `rules`, `forward_query_params`, `preset_params`) sent to a tree
through `/links` is a 400 rather than silently stored. Trees are never listed in
`/llms.txt` (ADR 0013), since they have no Destination to describe.

## Amendment – 2026-12-04

A Link that an active Link Tree lists as an Item can no longer be archived:
`DELETE /links/:id` and `PATCH /links/:id` with `status: "archived"` answer
409, naming the trees. Archiving an Item's Link used to succeed and quietly
drop the Item from the page, which the tree's editor never chose. An archived
tree does not block, since nobody can see its page; restoring it later still
drops any Item whose Link was archived meanwhile, at render time. The check
takes no lock, so a tree save and an archive of the same Link at the same
moment can both succeed.

## Amendment – 2026-12-04: Sections

A Link Tree can group its Items into Sections under Headings. A Heading is a
`link_tree_items` row with no `link_id` (migration 0012), in the same ordered
list as the Items; the Items after it, up to the next Heading, are its
Section. The alternative, a separate `link_tree_sections` table that Items
point into, was rejected: one list keeps reordering a single operation (moving
a Heading moves a Section boundary), and the cached page and the 50-entry cap
need no new shape. The cost is that `link_id` is now nullable, so every reader
of `link_tree_items` must allow for Headings, and Headings count toward
`LINK_TREE_MAX_ITEMS` but not toward a tree's `item_count`.

A collapsible Heading renders as `<details>`/`<summary>`, closed by default,
so folding needs no script and the page's CSP is unchanged. The renderer drops
a Section left with no Items, so a Heading never stands alone after its Links
expire or are archived.

## Amendment – 2026-12-04: Section layouts and anchors

Each Heading carries a `layout` (`list`, `grid` or `carousel`, migration 0013)
for its Section, drawn in CSS only: a two-column grid, or a row that swipes
sideways with scroll snapping. Showcase-style image cards were left out,
because a Link stores no preview image to show.

Every Section also gets a fragment id derived from its Heading
(`LinkTreeUtil.sectionAnchors`), shared by the page and the editor's "Copy
section link", instead of a standalone page per Section with its own Slug.
Anchors cost nothing on the hot path and need no new routes or Visit handling.
The trade-off: renaming a Heading changes its anchor, and folded Sections open
on arrival only in browsers that reveal a fragment's `<details>` ancestors.


## Amendment – 2026-12-11: Folders

A Heading can take a fourth layout, `folder`, and a `depth` (migration 0014),
so a tree can catalogue its Links Figma-style. A Folder shows on the page as a
card that previews its first three entries and counts its Links, and opens to
a view of its own, with breadcrumbs back up. Folders nest up to three levels
(`LINK_TREE_MAX_HEADING_DEPTH`).

Nesting is a `depth` on the Heading, not a `parent_id`. The list stays one
ordered list, a tree written out in order: a Heading at depth `d` sits inside
the nearest Folder before it at depth `d - 1`. This keeps the Sections
amendment's reasons intact: reordering is still one write, and the cached page
and the 50-entry cap need no new shape. The cost is that a Heading's depth is
only valid relative to the Headings before it, which a column check can't
express. `LinkTreeUtil.headingDepths` is the one rule: the server refuses a
list that breaks it, and the page and the editor lower a Heading to the depth
it allows. A Folder's own Items have to come before the Folders nested in it,
and moving a Folder's Heading doesn't move its contents.

Folder views open through CSS `:target` on the Folder's anchor, so the page
still runs no script and its CSP is unchanged. A browser without `:has()` shows
the opened view below the home content instead of in its place.

A card shows the target Link's favicon (`icon_url`, already stored from the
link metadata fetch). Each cached Item now carries its `icon_url`. Pages
cached before Folders carry no depth or icon, and render every Heading at the
top level.

## Amendment – 2026-12-11: Thumbnails

The showcase cards the layouts amendment left out, for want of an image, are
now in. Links gain `thumbnail_url` (migration 0015): the destination's
`og:image`, else `twitter:image`, read by the same server-side fetch as its
title and favicon (ADR 0014), so no new request leaves linq's server and
nothing is fetched when `LINQ_FETCH_LINK_METADATA` is off. A new destination
replaces the thumbnail and the icon, each with null when the new page has
none, since the old ones would misrepresent it. Existing Links get none until their
destination changes; there is no backfill.

A link's card in a Folder, a Folder card's preview tiles, and grid and
carousel Sections whose Links have pictures show the thumbnail, else the
favicon, else the label's initial; list Sections keep their text buttons. Both
pictures are CSS backgrounds, the favicon layered beneath the thumbnail,
because the page has no script to hide an `<img>` that fails: a failed picture
leaves the favicon or a plain tile instead of a broken-image icon. Visitors'
browsers load these images from the destination's own hosts, as they already
did favicons; the CSP's `img-src http: https: data:` allows it.

## Amendment – 2026-12-11: Icons

A fifth Section layout, `icons` (migration 0016), draws a Section's Links as
a row of round icons, each the Link's favicon or else its initial, named by
its label. A top-level icons Section is drawn in the header, under the
description, wherever its Heading sits in the list: that is where other
link-in-bio pages put social profiles. One nested in a Folder draws in place.
It is a layout rather than a separate list of social links on the tree, so it
reuses Items, ordering, favicons, the editor and the API unchanged. The icons
are favicons, not monochrome brand glyphs: the page fetches nothing of its
own, and keeping a glyph set per platform current is a cost with no end.

## Amendment – 2026-12-11: Items have a depth

An Item belonged to the Heading just above it, so within any Section all
Links came before the Sections nested in it, and a Link could not follow a
Folder at the top level. Items now carry a `depth` as Headings do (migration
0017): a Link at depth d+1 sits in the Section whose Heading is at depth d
above it, one at 0 on the top level. `LinkTreeUtil.placeItems` is the one rule
for the page, the server's check and the editor; placing a Link at a level
closes the Sections deeper than it. An Item sent without a depth, and a page
cached before this, still joins the Section above it, so older clients and
cached pages are unchanged; the migration backfilled every stored Item with
that Section's depth plus one. The page draws each level's entries in order:
a run of Links as one list, a run of Folders as one grid.

## Amendment – 2026-12-11: Flat Groups; Folders and icons removed

Folders and the icons row are gone, and Sections are now called Groups in the
editor and docs. Groups don't nest: a Heading always sits at the top level, and
a Link at depth 1 is in the Group above it, one at 0 on the top level, so Links
and Groups still interleave. A Heading's text may be empty: the Group then
shows its Links with no title, can't fold, and has no anchor. Migration 0018
turns stored Folder and icons Groups into lists, sets every Heading to depth 0,
and moves each nested Link into the Group just above it, so no Link leaves a
page; a check constraint now holds depth to 0 or 1, and 0 for a Heading. A page
cached before this draws any Folder or icons Group as a list. In a list, a Link
with a preview image shows it above its label, as a grid tile does.
