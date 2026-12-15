"use client"

import { type Actor, type Link, PermissionUtil } from "@linq/shared"
import { Archive, Link2, ListTree, RotateCcw, ScanLine, Trash2 } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { ConfirmButton, When } from "@/components/common"
import {
  Collection,
  forEachId,
  IconButton,
  PageHeader,
  plural,
  RowCard,
  RowCardTile,
  SelectionBar,
  SelectTile,
  ShortLink,
  shortLinkText,
  useSelection,
} from "@/components/patterns"
import { Button } from "@/components/ui/button"
import { useRun } from "../../lib/hooks"
import {
  useListLinksQuery,
  usePurgeArchivedLinksMutation,
  usePurgeLinkMutation,
  useUpdateLinkMutation,
} from "../../lib/store/links"

/**
 * Archived links — domains don't live here: domain archive/restore/purge
 * moved onto Settings → Domains itself, which already
 * shows every domain, active or archived, with a Restore action; a second
 * copy of that flow here would just be a duplicate trash can for the same
 * rows).
 *
 * `requires={PermissionUtil.can.purge}` is unchanged from before: archived rows are kept
 * forever (resources/docs/adr/0002) and purge is the only way to remove one, so
 * reaching this page at all is already an admin-only action.
 */
export default function ArchivesPage() {
  return (
    <AppShell requires={PermissionUtil.can.archives}>
      {(actor) => <Archives actor={actor} />}
    </AppShell>
  )
}

function Archives({ actor }: { actor: Actor }) {
  return (
    <div className="no-scrollbar flex h-full min-h-0 flex-col gap-4 overflow-y-auto px-7 py-6">
      <ArchivedLinksTab actor={actor} />
    </div>
  )
}

function ArchivedLinksTab({ actor }: { actor: Actor }) {
  const links = useListLinksQuery({ status: "archived", type: "all", limit: 200 })
  const rows = links.data?.data ?? []
  const [updateLink] = useUpdateLinkMutation()
  const [purgeLink] = usePurgeLinkMutation()
  const [purgeArchivedLinks] = usePurgeArchivedLinksMutation()
  const { run, saving } = useRun()
  const selection = useSelection(rows)
  const selectedRows = rows.filter((row) => selection.selected.includes(row.id))
  const canRestoreSelection =
    selectedRows.length > 0 &&
    selectedRows.every((row) => PermissionUtil.canResource(actor, "restore", row.type))
  const canPurgeSelection =
    selectedRows.length > 0 &&
    selectedRows.every((row) => PermissionUtil.canResource(actor, "purge", row.type))
  const canPurge = PermissionUtil.resourceTypes(actor, "purge").length > 0
  const picked = plural(selection.selected.length, "link")

  function restoreSelected() {
    const ids = selection.selected
    return run(
      () => forEachId(ids, (id) => updateLink({ id, body: { status: "active" } }).unwrap()),
      { success: `Restored ${picked}.`, fallback: "Could not restore those links." },
    )
  }

  function purgeSelected() {
    const ids = selection.selected
    return run(() => forEachId(ids, (id) => purgeLink(id).unwrap()), {
      success: `Deleted ${picked} for good.`,
      fallback: "Could not delete those links.",
    })
  }

  function restore(link: Link) {
    return run(() => updateLink({ id: link.id, body: { status: "active" } }).unwrap(), {
      fallback: "Could not restore that link.",
    })
  }

  function purge(link: Link) {
    return run(() => purgeLink(link.id).unwrap(), { fallback: "Could not delete that link." })
  }

  /** One call, server-side: `DELETE /v1/links/purge` destroys every archived
   *  link in one statement, not just the (at most 200) rows this tab has
   *  loaded — the old per-row fan-out could never reach past that page. */
  function emptyArchive() {
    return run(() => purgeArchivedLinks().unwrap(), {
      success: "Emptied the archive.",
      fallback: "Could not empty the archive.",
    })
  }

  return (
    <>
      <PageHeader
        title="Archives"
        description="Archived Links, Link Trees and Pixels stop serving their content. Restore them here, or delete them permanently."
        actions={
          rows.length > 0 && canPurge ? (
            <ConfirmButton
              variant="outline"
              className="shrink-0 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
              title="Empty the archive?"
              description="Deletes archived resources your key may purge, along with their Visits. Other resource types remain archived. This cannot be undone."
              confirmLabel="Empty archive"
              onConfirm={emptyArchive}
            >
              <Trash2 />
              Empty archive
            </ConfirmButton>
          ) : null
        }
      />

      {rows.length > 0 ? (
        <SelectionBar selection={selection}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cursor-pointer"
            disabled={saving || !canRestoreSelection}
            onClick={restoreSelected}
          >
            <RotateCcw />
            Restore
          </Button>
          <ConfirmButton
            size="sm"
            disabled={saving || !canPurgeSelection}
            title={`Delete ${picked} for good?`}
            description="This destroys each selected link and every visit ever recorded on it. It cannot be undone, and their slugs become free for reuse."
            confirmLabel="Delete for good"
            onConfirm={purgeSelected}
          >
            <Trash2 />
            Delete for good
          </ConfirmButton>
        </SelectionBar>
      ) : null}

      <Collection
        query={links}
        rows={rows}
        variant="list"
        emptyMessage="No archived links. Links you archive will show up here."
        emptyIcon={Archive}
      >
        {(link) => (
          <RowCard
            key={link.id}
            tile={
              <SelectTile selection={selection} id={link.id} label={shortLinkText(link)}>
                <RowCardTile>
                  {link.type === "tree" ? (
                    <ListTree className="size-4" />
                  ) : link.type === "pixel" ? (
                    <ScanLine className="size-4" />
                  ) : (
                    <Link2 className="size-4" />
                  )}
                </RowCardTile>
              </SelectTile>
            }
            actions={
              <>
                {PermissionUtil.canResource(actor, "restore", link.type) ? (
                  <IconButton
                    icon={RotateCcw}
                    label="Restore resource"
                    onClick={() => restore(link)}
                  />
                ) : null}
                {PermissionUtil.canResource(actor, "purge", link.type) ? (
                  <ConfirmButton
                    className="size-10"
                    ariaLabel="Delete permanently"
                    title={`Delete ${shortLinkText(link)}?`}
                    description="This destroys the link and every visit ever recorded on it. It cannot be undone, and the slug becomes free for reuse on this domain."
                    confirmLabel="Delete for good"
                    confirmText={link.slug}
                    onConfirm={() => purge(link)}
                  >
                    <Trash2 />
                  </ConfirmButton>
                ) : null}
              </>
            }
          >
            <ShortLink link={link} />
            <span className="truncate text-xs text-muted-foreground">
              {link.type === "tree"
                ? "Link Tree"
                : link.type === "pixel"
                  ? "Pixel"
                  : link.destination}{" "}
              · Archived <When iso={link.updated_at} relative />
            </span>
          </RowCard>
        )}
      </Collection>
    </>
  )
}
