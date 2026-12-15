"use client"

import { type Actor, type Link, PermissionUtil } from "@linq/shared"
import {
  Archive,
  BarChart3,
  Code2,
  MoreVertical,
  Pencil,
  Plus,
  ScanLine,
  Search,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { AppShell } from "@/components/app-shell"
import { CopyButton, When } from "@/components/common"
import {
  BulkArchiveBar,
  Collection,
  DomainPicker,
  IconButton,
  PageHeader,
  RowCard,
  RowCardTile,
  type Selection,
  SelectTile,
  ShortLink,
  shortLinkText,
  Tag,
  useSelection,
} from "@/components/patterns"
import { PixelFormDialog } from "@/components/pixel-form-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { useDebounced, useRun } from "@/lib/hooks"
import { pixelEmbedCode } from "@/lib/pixels"
import { useArchiveLinkMutation, useLinksFeedInfiniteQuery } from "@/lib/store/links"

export default function PixelsPage() {
  return (
    <AppShell requires={(actor) => PermissionUtil.canResource(actor, "read", "pixel")}>
      {(actor) => <Pixels actor={actor} />}
    </AppShell>
  )
}

function Pixels({ actor }: { actor: Actor }) {
  const [search, setSearch] = useState("")
  const [domain, setDomain] = useState("")
  const [tags, setTags] = useState("")
  const [editing, setEditing] = useState<Link | "new" | null>(null)
  const [code, setCode] = useState<Link | null>(null)
  const settledSearch = useDebounced(search)
  const settledTags = useDebounced(tags)
  const pixels = useLinksFeedInfiniteQuery({
    type: "pixel",
    search: settledSearch || undefined,
    domain_id: domain || undefined,
    tags: settledTags || undefined,
    order: "desc",
  })
  const rows = pixels.data?.pages.flatMap((page) => page.data) ?? []
  const selection = useSelection(rows)
  const archivable = PermissionUtil.canResource(actor, "archive", "pixel")
  const canCreate = PermissionUtil.canResource(actor, "create", "pixel")
  const filtering = Boolean(settledSearch || domain || settledTags)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-4 px-5 pt-6 pb-4 sm:px-7">
        <PageHeader
          title="Pixels"
          description="Measure image requests from HTML emails and external pages."
          actions={
            canCreate ? (
              <Button className="cursor-pointer" onClick={() => setEditing("new")}>
                <Plus className="size-3.5" />
                Create pixel
              </Button>
            ) : undefined
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-[300px]">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input
              aria-label="Search pixels"
              className="pl-9"
              placeholder="Search pixels"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <DomainPicker multiple value={domain} onChange={setDomain} />
          <Input
            aria-label="Filter pixels by tags"
            className="w-full sm:w-40"
            placeholder="Filter by tags"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
          />
        </div>
        {archivable && rows.length > 0 ? (
          <BulkArchiveBar selection={selection} noun="pixel" />
        ) : null}
      </div>
      <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-6 sm:px-7">
        <Collection
          query={pixels}
          rows={rows}
          variant="list"
          emptyMessage={
            filtering
              ? "No pixels match these filters."
              : "No pixels yet. Create one and copy its image tag into your content."
          }
          emptyIcon={filtering ? Search : ScanLine}
        >
          {(pixel: Link) => (
            <PixelRow
              key={pixel.id}
              selection={archivable ? selection : undefined}
              actor={actor}
              pixel={pixel}
              onCode={() => setCode(pixel)}
              onEdit={() => setEditing(pixel)}
            />
          )}
        </Collection>
        {pixels.hasNextPage ? (
          <div className="flex justify-center">
            <Button
              variant="outline"
              className="cursor-pointer"
              disabled={pixels.isFetchingNextPage}
              onClick={() => pixels.fetchNextPage()}
            >
              {pixels.isFetchingNextPage ? "Loading…" : "Load more"}
            </Button>
          </div>
        ) : null}
      </div>
      {editing ? (
        <PixelFormDialog
          key={editing === "new" ? "new" : editing.id}
          pixel={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={(pixel) => {
            setEditing(null)
            setCode(pixel)
          }}
        />
      ) : null}
      {code ? <PixelCode pixel={code} onClose={() => setCode(null)} /> : null}
    </div>
  )
}

function PixelRow({
  actor,
  pixel,
  selection,
  onCode,
  onEdit,
}: {
  actor: Actor
  pixel: Link
  selection?: Selection
  onCode: () => void
  onEdit: () => void
}) {
  const router = useRouter()
  const [archive] = useArchiveLinkMutation()
  const { run } = useRun()
  const [confirmArchive, setConfirmArchive] = useState(false)
  const editable = PermissionUtil.canResource(actor, "update", "pixel")
  const archivable = PermissionUtil.canResource(actor, "archive", "pixel")
  const expired = pixel.expires_at ? Date.parse(pixel.expires_at) <= Date.now() : false

  return (
    <>
      <RowCard
        tile={
          <SelectTile selection={selection} id={pixel.id} label={shortLinkText(pixel)}>
            <RowCardTile>
              <ScanLine className="size-4" />
            </RowCardTile>
          </SelectTile>
        }
        className="px-5 py-3"
        actions={
          <>
            <IconButton icon={Code2} label="Get code" onClick={onCode} />
            {PermissionUtil.can.readAnalytics(actor) ? (
              <IconButton
                icon={BarChart3}
                label="View analytics"
                onClick={() => router.push(`/analytics/?link_id=${pixel.id}`)}
              />
            ) : null}
            {editable || archivable ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton icon={MoreVertical} label="More options" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {editable ? (
                    <DropdownMenuItem onClick={onEdit}>
                      <Pencil />
                      Edit
                    </DropdownMenuItem>
                  ) : null}
                  {archivable ? (
                    <DropdownMenuItem onClick={() => setConfirmArchive(true)}>
                      <Archive />
                      Archive
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      >
        <div className="flex min-w-0 items-center gap-2">
          {pixel.name ? <span className="truncate text-sm font-semibold">{pixel.name}</span> : null}
          <ShortLink link={pixel} className="text-[12.5px] font-medium text-foreground" />
          {expired ? <Tag>Expired</Tag> : null}
        </div>
        <span className="flex items-center gap-1 truncate text-xs text-muted-foreground tabular-nums">
          {(pixel.human_visits + pixel.bot_visits).toLocaleString()}{" "}
          {pixel.human_visits + pixel.bot_visits === 1 ? "Visit" : "Visits"}
          <span aria-hidden>·</span>
          <When iso={pixel.created_at} relative />
        </span>
        {pixel.tags.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {pixel.tags.map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
          </div>
        ) : null}
      </RowCard>

      <Dialog open={confirmArchive} onOpenChange={setConfirmArchive}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive {shortLinkText(pixel)}?</DialogTitle>
            <DialogDescription>
              The pixel stops returning its image immediately. Nothing is deleted, and the slug
              stays taken, so you can restore it later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmArchive(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setConfirmArchive(false)
                run(() => archive(pixel.id).unwrap(), {
                  success: "Pixel archived.",
                  fallback: "Could not archive that pixel.",
                })
              }}
            >
              Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function PixelCode({ pixel, onClose }: { pixel: Link; onClose: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{pixel.name}</DialogTitle>
          <DialogDescription>
            Paste the image tag into your email or page HTML. Each image request records a Visit.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Image URL</span>
            <div className="flex items-center gap-3 rounded-lg bg-muted p-3">
              <code className="min-w-0 flex-1 break-all text-xs">{pixel.short_url}</code>
              <CopyButton value={pixel.short_url} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">HTML image tag</span>
            <div className="flex items-start gap-3 rounded-lg bg-muted p-3">
              <code className="min-w-0 flex-1 break-all text-xs leading-relaxed">
                {pixelEmbedCode(pixel.short_url)}
              </code>
              <CopyButton value={pixelEmbedCode(pixel.short_url)} />
            </div>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Visits count image requests. Mail proxies, blocked images and automated fetches can
            affect totals; they do not confirm that someone read an email.
          </p>
          <p className="text-xs text-muted-foreground">
            Created <When iso={pixel.created_at} />. Copying code here does not load the image or
            add a Visit.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
