"use client"

import { cn } from "cn"
import { Archive } from "lucide-react"
import { type ReactNode, useState } from "react"
import { ConfirmButton } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { useRun } from "@/lib/hooks"
import { useArchiveLinkMutation } from "@/lib/store/links"

export type Selection = ReturnType<typeof useSelection>

/**
 * Which rows of a list are ticked. Only ids still in `rows` count as
 * selected, so a row that leaves the list (archived, restored, filtered out)
 * can never be acted on by a bulk action it is no longer shown in.
 */
export function useSelection(rows: { id: string }[]) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const selected = rows.filter((row) => picked.has(row.id)).map((row) => row.id)
  const all = rows.length > 0 && selected.length === rows.length

  return {
    selected,
    checked: (id: string) => picked.has(id),
    toggle: (id: string, on: boolean) =>
      setPicked((current) => {
        const next = new Set(current)
        if (on) next.add(id)
        else next.delete(id)
        return next
      }),
    setAll: (on: boolean) => setPicked(new Set(on ? rows.map((row) => row.id) : [])),
    clear: () => setPicked(new Set()),
    allState: all ? true : selected.length > 0 ? ("indeterminate" as const) : false,
  }
}

/**
 * A row's tile that turns into its tick box. The box covers the tile while the
 * row is hovered or the box has focus, and on every row once anything is
 * selected, so selecting never shifts a row sideways. Needs a `group/row`
 * ancestor, which `RowCard` is.
 */
export function SelectTile({
  selection,
  id,
  label,
  children,
}: {
  /** Absent when the actor can't act on rows in bulk: the tile is left as is. */
  selection?: Selection
  id: string
  label: string
  children: ReactNode
}) {
  if (!selection) return children
  const showing = selection.selected.length > 0
  return (
    <div className="relative shrink-0">
      {children}
      <div
        className={cn(
          "absolute inset-0 flex items-center justify-center rounded-lg border bg-background transition-opacity duration-150 focus-within:opacity-100 motion-reduce:transition-none",
          showing ? "opacity-100" : "opacity-0 group-hover/row:opacity-100",
        )}
      >
        <Checkbox
          aria-label={`Select ${label}`}
          checked={selection.checked(id)}
          onCheckedChange={(on) => selection.toggle(id, on === true)}
          onClick={(event) => event.stopPropagation()}
          className="cursor-pointer"
        />
      </div>
    </div>
  )
}

/**
 * Select-all and the bulk actions, floating at the bottom of the screen while
 * anything is selected, so it never pushes the list around. Hidden otherwise.
 */
export function SelectionBar({
  selection,
  children,
}: {
  selection: Selection
  /** The bulk actions. */
  children: ReactNode
}) {
  const count = selection.selected.length
  if (count === 0) return null
  return (
    <div
      role="toolbar"
      aria-label="Bulk actions"
      className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border bg-card py-2 pr-2 pl-4 text-sm shadow-lg transition-[opacity,translate] duration-200 ease-out starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none"
    >
      <Checkbox
        aria-label="Select all"
        checked={selection.allState}
        onCheckedChange={(on) => selection.setAll(on === true)}
        className="cursor-pointer"
      />
      <span className="whitespace-nowrap">{count} selected</span>
      <div className="flex items-center gap-2">
        {children}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="cursor-pointer"
          onClick={selection.clear}
        >
          Clear
        </Button>
      </div>
    </div>
  )
}

/**
 * Runs `act` for every id at once and waits for all of them, so one failure
 * doesn't hide how many others went through. Throws one summary for `useRun`
 * to toast.
 *
 * ponytail: one request per id; add a bulk endpoint if selections grow past a few hundred.
 */
export async function forEachId(ids: string[], act: (id: string) => Promise<unknown>) {
  const results = await Promise.allSettled(ids.map(act))
  const rejected = results.filter((result) => result.status === "rejected")
  if (rejected.length === 0) return
  // The first reason is usually the reason for all of them, e.g. "link is used in a link tree".
  const first = rejected[0].reason as { message?: unknown } | undefined
  const reason = typeof first?.message === "string" ? first.message : ""
  const rest = rejected.length < ids.length ? " The rest went through." : ""
  throw new Error(
    `${rejected.length} of ${ids.length} failed${reason ? `: ${reason}` : "."}${rest}`,
  )
}

/** "1 link" / "3 links". */
export function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`
}

/** The Short links, Link Trees and Pixels bulk action: archive every selected row. */
export function BulkArchiveBar({ selection, noun }: { selection: Selection; noun: string }) {
  const [archiveLink] = useArchiveLinkMutation()
  const { run, saving } = useRun()
  const picked = plural(selection.selected.length, noun)

  function archiveSelected() {
    const ids = selection.selected
    return run(() => forEachId(ids, (id) => archiveLink(id).unwrap()), {
      success: `Archived ${picked}.`,
      fallback: `Could not archive those ${noun}s.`,
    })
  }

  return (
    <SelectionBar selection={selection}>
      <ConfirmButton
        size="sm"
        disabled={saving}
        title={`Archive ${picked}?`}
        description="They stop working immediately. You can restore them, or delete them for good, from Archives."
        confirmLabel="Archive"
        onConfirm={archiveSelected}
      >
        <Archive />
        Archive
      </ConfirmButton>
    </SelectionBar>
  )
}
