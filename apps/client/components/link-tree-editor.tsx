"use client"

import {
  LINK_TREE_ACCENTS,
  LINK_TREE_DEFAULT_ACCENT,
  LINK_TREE_MAX_ITEMS,
  type LinkTree,
  type LinkTreeAppearance,
  type LinkTreeButtonStyle,
  type LinkTreeItemInput,
  type LinkTreePage,
  type LinkTreeSectionLayout,
  LinkTreeUtil,
} from "@linq/shared"
import { skipToken } from "@reduxjs/toolkit/query/react"
import { cn } from "cn"
import {
  ArrowLeft,
  AtSign,
  Check,
  Folder,
  FolderInput,
  GripVertical,
  Link2,
  List,
  ListTree,
  Pencil,
  Plus,
  X,
} from "lucide-react"
import { useRouter } from "next/navigation"
import {
  type DragEvent,
  type FormEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { CopyButton, Field } from "@/components/common"
import { ShortLinkField } from "@/components/link-form-dialog"
import { IconButton, LinkFilter } from "@/components/patterns"
import { TagPicker } from "@/components/tag-picker"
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
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { withScheme } from "../lib/api"
import { useRun } from "../lib/hooks"
import {
  applyDrop,
  buildOutline,
  canHoldHeadings,
  canPlace,
  type Drop,
  insertItem,
  moveInto,
  type OutlineNode,
  removeBlock,
  stepEntry,
} from "../lib/link-tree-outline"
import { randomSlug } from "../lib/slug"
import { useListDomainsQuery } from "../lib/store/domains"
import {
  useCreateLinkTreeMutation,
  useGetLinkTreeQuery,
  useUpdateLinkTreeMutation,
} from "../lib/store/link-trees"

/**
 * One entry while it is being edited: an existing Link, a URL that becomes one
 * on save, or a Heading that starts a Section (its `label` is the heading text).
 * `depth` places it (`LinkTreeUtil.placeItems`): a Heading's nests it inside
 * the Folder before it, a Link's puts it in the Section open above it at that
 * level, or at the top.
 */
type ItemDraft = {
  key: string
  label: string
  target:
    | {
        kind: "link"
        id: string
        name: string
        short_url: string
        domain_id: string
        icon_url: string | null
        thumbnail_url: string | null
        depth: number
      }
    | { kind: "url"; url: string; depth: number }
    | { kind: "heading"; collapsible: boolean; layout: LinkTreeSectionLayout; depth: number }
}

type Draft = {
  domain_id: string
  slug: string
  name: string
  description: string
  image_url: string
  appearance: LinkTreeAppearance
  accent: string
  button_style: LinkTreeButtonStyle
  tags: string[]
  items: ItemDraft[]
}

const APPEARANCES: { value: LinkTreeAppearance; label: string }[] = [
  { value: "auto", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
]

const SECTION_LAYOUTS: { value: LinkTreeSectionLayout; label: string }[] = [
  { value: "list", label: "List" },
  { value: "grid", label: "Grid" },
  { value: "carousel", label: "Carousel" },
  { value: "folder", label: "Folder" },
  { value: "icons", label: "Icons" },
]

const BUTTON_STYLES: { value: LinkTreeButtonStyle; label: string }[] = [
  { value: "filled", label: "Filled" },
  { value: "outline", label: "Outline" },
  { value: "soft", label: "Soft" },
]

const HEX = /^#[0-9a-fA-F]{6}$/

/**
 * Create, Edit and Duplicate for a Link Tree, as a page of its own. `id` is
 * the tree being edited (`mode` `"edit"`) or the one being duplicated (`mode`
 * `"create"`); either way its page is loaded first, since nothing else on the
 * route carries it.
 */
export function LinkTreeEditor({ mode, id }: { mode: "create" | "edit"; id?: string }) {
  const router = useRouter()
  const tree = useGetLinkTreeQuery(id ?? skipToken)
  const title = mode === "edit" ? "Edit link tree" : id ? "Duplicate link tree" : "Create link tree"

  if (id && !tree.data) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <EditorHeader title={title} onBack={() => router.push("/link-trees/")} />
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-7 py-6">
          {tree.isError ? (
            <p className="text-sm text-destructive">Could not load this link tree.</p>
          ) : (
            <>
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-24 w-full" />
            </>
          )}
        </div>
      </div>
    )
  }

  return <LinkTreeForm mode={mode} title={title} tree={tree.data} />
}

/** The page's top bar: back to the list, the title, and the page's actions. */
function EditorHeader({
  title,
  onBack,
  children,
}: {
  title: string
  onBack: () => void
  children?: ReactNode
}) {
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-3 border-b px-7 py-4">
      <IconButton icon={ArrowLeft} label="Back to link trees" onClick={onBack} />
      <div className="min-w-0">
        <h1 className="font-heading text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">
          One short link that opens a page listing your other links.
        </p>
      </div>
      {children ? <div className="ml-auto flex items-center gap-2">{children}</div> : null}
    </header>
  )
}

function LinkTreeForm({
  mode,
  title,
  tree,
}: {
  mode: "create" | "edit"
  title: string
  tree?: LinkTree
}) {
  const router = useRouter()
  const domains = useListDomainsQuery({ limit: 200 })
  const activeDomains = (domains.data?.data ?? []).filter((domain) => domain.status === "active")
  const [createLinkTree] = useCreateLinkTreeMutation()
  const [updateLinkTree] = useUpdateLinkTreeMutation()
  const { run, saving } = useRun()

  const initial = useMemo(() => draftFrom(tree, mode), [tree, mode])
  const [draft, setDraft] = useState<Draft>(initial)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [brokenImage, setBrokenImage] = useState<string | null>(null)
  const imageSrc = draft.image_url.trim() ? withScheme(draft.image_url.trim()) : ""

  // Let the browser say whether the URL is really an image, e.g. not a Google Images results page.
  useEffect(() => {
    if (!imageSrc) return
    const probe = new Image()
    probe.onload = () => setBrokenImage(null)
    probe.onerror = () => setBrokenImage(imageSrc)
    probe.src = imageSrc
    return () => {
      probe.onload = probe.onerror = null
    }
  }, [imageSrc])
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))

  const domainId =
    mode === "create" ? draft.domain_id || activeDomains[0]?.id || "" : tree?.domain_id
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const accentValid = HEX.test(draft.accent)
  const full = draft.items.length >= LINK_TREE_MAX_ITEMS
  const blankHeading = draft.items.some(
    (item) => item.target.kind === "heading" && !item.label.trim(),
  )

  // A reload or closed tab would lose the draft; the browser asks first.
  // ponytail: sidebar navigation isn't guarded, the App Router has no blocker API yet.
  useEffect(() => {
    if (!dirty || saving) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty, saving])

  const leave = () => router.push("/link-trees/")

  function requestClose() {
    if (dirty && !saving) setConfirmDiscard(true)
    else leave()
  }

  function changeDomain(id: string) {
    // An Item must live on the tree's own Domain, so Links picked on the old one go.
    setDraft((current) => ({
      ...current,
      domain_id: id,
      items: current.items.filter(
        (item) => item.target.kind !== "link" || item.target.domain_id === id,
      ),
    }))
  }

  function submit() {
    const items = draft.items.map(itemInput)
    const page = {
      name: draft.name.trim(),
      appearance: draft.appearance,
      accent: draft.accent.toLowerCase(),
      button_style: draft.button_style,
      tags: draft.tags,
      items,
    }
    const image_url = draft.image_url.trim() ? withScheme(draft.image_url.trim()) : null

    if (mode === "create") {
      return run(
        () =>
          createLinkTree({
            ...page,
            domain_id: domainId as string,
            slug: draft.slug.trim().replace(/^\/+|\/+$/g, "") || undefined,
            description: draft.description.trim() || undefined,
            image_url,
          }).unwrap(),
        {
          success: "Link tree created.",
          fallback: "Could not create the link tree.",
          onSuccess: leave,
        },
      )
    }
    return run(
      () =>
        updateLinkTree({
          id: (tree as LinkTree).id,
          body: { ...page, description: draft.description.trim() || null, image_url },
        }).unwrap(),
      { success: "Saved.", fallback: "Could not save.", onSuccess: leave },
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <EditorHeader title={title} onBack={requestClose}>
        <Button type="button" variant="outline" className="cursor-pointer" onClick={requestClose}>
          Cancel
        </Button>
        <Button
          type="button"
          className="cursor-pointer"
          disabled={saving || !draft.name.trim() || !accentValid || !domainId || blankHeading}
          onClick={submit}
        >
          {mode === "create" ? "Create link tree" : "Save changes"}
        </Button>
      </EditorHeader>

      {/* relative: absolutely positioned descendants (sr-only labels) anchor here,
          not to the document, which they would otherwise stretch into scrolling. */}
      <div className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-7 py-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-6">
            <Section title="Page">
              <Field label="Title">
                <Input
                  value={draft.name}
                  onChange={(event) => set("name", event.target.value)}
                  placeholder="Ada Lovelace"
                  maxLength={200}
                />
              </Field>
              <Field
                label="Short link"
                hint={
                  mode === "edit"
                    ? "Short links can't be changed after creation — existing copies would stop working."
                    : undefined
                }
              >
                <ShortLinkField
                  mode={mode}
                  domain_host={tree?.domain_host}
                  domain_id={domainId ?? ""}
                  domains={activeDomains}
                  onDomainChange={changeDomain}
                  slug={draft.slug}
                  onSlugChange={(slug) => set("slug", slug)}
                />
              </Field>
              <Field label="Description">
                <Textarea
                  value={draft.description}
                  onChange={(event) => set("description", event.target.value)}
                  placeholder="A line or two about you"
                  maxLength={500}
                  rows={2}
                  className="min-h-0 resize-none"
                />
              </Field>
              <Field label="Image URL" hint="Shown as a round avatar. Leave empty for an initial.">
                <Input
                  value={draft.image_url}
                  onChange={(event) => set("image_url", event.target.value)}
                  placeholder="example.com/avatar.png"
                />
              </Field>
              {imageSrc && brokenImage === imageSrc ? (
                <p aria-live="polite" className="-mt-4 text-xs text-destructive">
                  This doesn't look like an image. Use a direct image link (right-click the image →
                  Copy image address), not a page that shows it.
                </p>
              ) : null}
              <Field label="Tags">
                <TagPicker
                  value={draft.tags}
                  onChange={(tags) => set("tags", tags)}
                  creatable
                  placeholder="No tags"
                />
              </Field>
            </Section>

            <Section title="Appearance">
              <Row label="Theme">
                <Segmented
                  label="Theme"
                  value={draft.appearance}
                  options={APPEARANCES}
                  onChange={(appearance) => set("appearance", appearance)}
                />
              </Row>
              <Row label="Buttons">
                <Segmented
                  label="Button style"
                  value={draft.button_style}
                  options={BUTTON_STYLES}
                  onChange={(style) => set("button_style", style)}
                />
              </Row>
              <Row label="Accent">
                <AccentPicker value={draft.accent} onChange={(accent) => set("accent", accent)} />
              </Row>
              <AccentHint accent={draft.accent} style={draft.button_style} />
            </Section>

            <Section
              title="Items"
              aside={
                <span className="text-xs text-muted-foreground tabular-nums">
                  {draft.items.length}/{LINK_TREE_MAX_ITEMS}
                </span>
              }
            >
              <ItemsEditor
                pageUrl={mode === "edit" && !dirty ? tree?.short_url : undefined}
                items={draft.items}
                onChange={(items) => set("items", placeItems(items))}
                domainId={domainId ?? ""}
                full={full}
              />
            </Section>
          </div>

          <aside className="hidden lg:block">
            {/* top-6 matches the scroll area's py-6, so the preview never shifts as scrolling starts. */}
            <div className="sticky top-6 flex flex-col gap-3">
              <span className="text-xs font-medium text-muted-foreground">Preview</span>
              <PhonePreview page={previewPage(draft)} />
            </div>
          </aside>
        </div>
      </div>

      <Dialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard your changes?</DialogTitle>
            <DialogDescription>
              {mode === "create"
                ? "This link tree hasn't been created yet."
                : "Your edits to this link tree haven't been saved."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmDiscard(false)}>
              Keep editing
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setConfirmDiscard(false)
                leave()
              }}
            >
              Discard
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Section({
  title,
  aside,
  children,
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-4 border-t pt-6 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** A label on the left and its control on the right — the Appearance rows. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

/** A small radio group drawn as a segmented control. Arrow keys move the choice, as in any radio group. */
function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-muted p-0.5">
      {options.map((option, i) => {
        const checked = option.value === value
        return (
          // biome-ignore lint/a11y/useSemanticElements: a styled segmented control; role, aria-checked, roving tabindex and arrow keys give it native radio semantics
          <button
            key={option.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              const step =
                event.key === "ArrowRight" || event.key === "ArrowDown"
                  ? 1
                  : event.key === "ArrowLeft" || event.key === "ArrowUp"
                    ? -1
                    : 0
              if (!step) return
              event.preventDefault()
              const next = (i + step + options.length) % options.length
              onChange(options[next].value)
              refs.current[next]?.focus()
            }}
            className={cn(
              "h-7 cursor-pointer rounded-md px-3 text-[12.5px] transition-[background-color,color,box-shadow,transform] duration-150 ease-out outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.97] motion-reduce:active:scale-100",
              checked
                ? "bg-background font-medium text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

const SWATCH =
  "size-6 cursor-pointer rounded-full ring-offset-2 ring-offset-background transition-[transform,box-shadow] duration-150 ease-out outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.92] motion-reduce:active:scale-100"

/**
 * The curated accents as swatches, then one more swatch that opens the
 * system colour picker. A picker always yields a valid colour, so there is no
 * hex to mistype. Once a custom colour is chosen, that swatch shows it.
 */
function AccentPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const current = value.toLowerCase()
  const custom = !(LINK_TREE_ACCENTS as readonly string[]).includes(current)
  return (
    <div role="radiogroup" aria-label="Accent colour" className="flex items-center gap-1.5">
      {LINK_TREE_ACCENTS.map((accent) => {
        const checked = accent === current
        return (
          // biome-ignore lint/a11y/useSemanticElements: colour swatches drawn as buttons, announced as radios with aria-checked
          <button
            key={accent}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={accent}
            onClick={() => onChange(accent)}
            className={cn(SWATCH, checked && "ring-2 ring-foreground")}
            style={{ background: accent }}
          />
        )
      })}
      {/* The native input sits invisibly over the swatch, so a click on the
          swatch is a click on the input and opens the system picker. */}
      <label
        className={cn(
          SWATCH,
          "relative overflow-hidden focus-within:ring-[3px] focus-within:ring-ring/50",
          custom && "ring-2 ring-foreground",
        )}
        style={{
          background: custom
            ? current
            : "conic-gradient(from 0deg, #ef4444, #f59e0b, #84cc16, #10b981, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)",
        }}
        title="Custom colour"
      >
        <input
          type="color"
          aria-label="Custom accent colour"
          value={HEX.test(current) ? current : LINK_TREE_DEFAULT_ACCENT}
          onChange={(event) => onChange(event.target.value.toLowerCase())}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  )
}

/** Warns before saving an accent the page can't put readable text on. */
function AccentHint({ accent, style }: { accent: string; style: LinkTreeButtonStyle }) {
  if (!HEX.test(accent) || style !== "filled") return null
  const ratio = LinkTreeUtil.contrastRatio(accent, LinkTreeUtil.contrastText(accent))
  if (ratio >= 4.5) return null
  return (
    <p className="text-xs text-muted-foreground">
      Button text is hard to read on this colour ({ratio.toFixed(1)}:1). A darker or lighter shade
      will read better.
    </p>
  )
}

/**
 * The Items, drawn as the page nests them: each Section and Folder is a box
 * holding its Links, and a Folder also holds the boxes nested in it, so what
 * belongs where is never a guess. Each box adds straight into itself. A Link
 * drags, or moves with the arrow keys on its handle, through the list and
 * into whichever box it lands in; dropping it on a box's header puts it first
 * in that box. A box moves the same way among its siblings, taking everything
 * inside it along. No reorder animation: it repeats many times in one edit.
 */
function ItemsEditor({
  items,
  onChange,
  pageUrl,
  domainId,
  full,
}: {
  items: ItemDraft[]
  onChange: (items: ItemDraft[]) => void
  /** The live page's URL, once the tree is saved with no edits pending. */
  pageUrl?: string
  domainId: string
  /** The tree holds as many Items as it can. */
  full: boolean
}) {
  const [armed, setArmed] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  // Where a drop would land, shown while dragging. Nothing moves until the
  // drop: moving the dragged row mid-drag remounts it in another list, and
  // the browser cancels a drag whose source leaves the page.
  const [drop, setDrop] = useState<Drop | null>(null)
  // The Item just added: its title field takes focus, so naming it is the next keystroke.
  const [focusKey, setFocusKey] = useState<string | null>(null)
  // Where the add panel is open: a box's key, or null for the top level.
  const [addTo, setAddTo] = useState<string | null>(null)
  const handles = useRef(new Map<string, HTMLButtonElement>())
  const titles = useRef(new Map<string, HTMLInputElement>())

  useEffect(() => {
    if (focusKey) titles.current.get(focusKey)?.focus()
  }, [focusKey])

  const outline = buildOutline(items)
  // A removed box closes its panel; the top level's opens instead.
  const openBox = addTo && outline.byKey.has(addTo) ? addTo : null
  // Computed as the page computes them, so a copied link lands on its Section.
  const headings = items.filter((item) => item.target.kind === "heading")
  const ids = LinkTreeUtil.sectionAnchors(headings.map((item) => item.label.trim()))
  const anchors = new Map(headings.map((item, i) => [item.key, ids[i]]))

  const track = (map: Map<string, HTMLElement>, key: string) => (el: HTMLElement | null) => {
    if (el) map.set(key, el)
    else map.delete(key)
  }
  const add = (next: ItemDraft[], key: string) => {
    onChange(next)
    setFocusKey(key)
  }
  const keepFocus = (key: string) => requestAnimationFrame(() => handles.current.get(key)?.focus())
  const draggedItem = dragging ? items.find((item) => item.key === dragging) : undefined
  const dragProps = (key: string) => ({
    draggable: armed === key,
    // The whole card picks it up, not just the handle; a field, button or
    // link inside it keeps its own press, so text can still be selected.
    onPointerDown: (event: PointerEvent) => {
      if ((event.target as HTMLElement).closest("input,textarea,a,button:not([data-handle])"))
        return
      event.stopPropagation()
      setArmed(key)
    },
    onPointerUp: () => setArmed(null),
    onDragStart: (event: DragEvent) => {
      event.stopPropagation()
      event.dataTransfer.effectAllowed = "move"
      // Firefox starts no drag without data. A type of its own, so dropping
      // on a text field elsewhere pastes nothing.
      event.dataTransfer.setData("application/x-linq-item", key)
      setDragging(key)
    },
    onDragEnd: () => {
      setDragging(null)
      setDrop(null)
      setArmed(null)
    },
  })
  /**
   * Accepts a drag here and shows where it would land, when it can land
   * there. When it can't, the drop is refused here rather than passed to the
   * box around, which would show a ring on a box the pointer isn't over.
   */
  const fits = (next: Drop) =>
    Boolean(draggedItem) && applyDrop(items, draggedItem?.key ?? "", next) !== items
  const offer = (event: DragEvent, next: Drop) => {
    event.stopPropagation()
    if (!fits(next)) {
      if (drop) setDrop(null)
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
    if (drop?.key !== next.key || drop.at !== next.at) setDrop(next)
  }
  /** Above or below the middle of what the pointer is over. */
  const half = (event: DragEvent): "before" | "after" => {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientY < rect.top + rect.height / 2 ? "before" : "after"
  }
  const land = (event: DragEvent) => {
    event.preventDefault()
    event.stopPropagation()
    if (draggedItem && drop) onChange(applyDrop(items, draggedItem.key, drop))
    setDragging(null)
    setDrop(null)
    setArmed(null)
  }
  const marked = (key: string | null, at: Drop["at"]) =>
    dragging !== null && drop?.key === key && drop.at === at
  const boxName = (key: string) => {
    const item = items.find((other) => other.key === key)
    const node = outline.byKey.get(key)
    return item?.label.trim() || (node?.folder ? "folder" : "section")
  }

  // Every place an Item can go, in page order: the top level, then each box,
  // indented by how deep it sits, as the Move to menu lists them.
  const destinations: Destination[] = [
    { key: null, name: "Top level", depth: 0, folder: false, icons: false },
  ]
  // Boxes are keyed in list order, which is page order.
  for (const node of outline.byKey.values()) {
    const target = items[node.index].target
    destinations.push({
      key: node.key,
      name: boxName(node.key),
      depth: node.depth + 1,
      folder: node.folder,
      icons: target.kind === "heading" && target.layout === "icons",
    })
  }
  /** The box an entry sits in, or null at the top level. */
  const containerOf = (key: string) => outline.parentOf.get(key)?.key ?? null
  /** Whether a box is `node` or sits inside it. */
  const within = (key: string, node: OutlineNode) => {
    for (let at = outline.byKey.get(key) ?? null; at; at = at.parent) if (at === node) return true
    return false
  }

  function handle(item: ItemDraft, onKey: (step: -1 | 1) => void) {
    return (
      <button
        type="button"
        ref={track(handles.current, item.key)}
        aria-label={`Reorder ${item.label || targetName(item)}. Use the arrow keys to move it.`}
        data-handle
        onKeyDown={(event) => {
          const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : null
          if (step === null) return
          event.preventDefault()
          onKey(step)
          keepFocus(item.key)
        }}
        className="flex h-8 w-6 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" />
      </button>
    )
  }

  /** One entry of a level, in list order: a Link's row or a box. */
  function entry(index: number): ReactNode {
    const node = outline.byKey.get(items[index].key)
    return node ? box(node) : linkRow(index)
  }

  function linkRow(index: number) {
    const item = items[index]
    if (item.target.kind === "heading") return null
    const target = item.target
    return (
      <li
        key={item.key}
        {...dragProps(item.key)}
        onDragOver={(event) => {
          if (!draggedItem || draggedItem.key === item.key) return
          offer(event, { key: item.key, at: half(event) })
        }}
        onDrop={land}
        className={cn(
          "relative flex items-center gap-2 rounded-lg border bg-card py-1.5 pr-1.5 pl-1 transition-[opacity,translate] duration-200 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none",
          dragging === item.key && "opacity-50",
          marked(item.key, "before") && LINE_ABOVE,
          marked(item.key, "after") && LINE_BELOW,
        )}
      >
        {handle(item, (step) => onChange(stepEntry(items, item.key, step)))}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* Reads as a field: a border on hover and focus, a pencil cue,
            and a muted placeholder naming the title used when it's empty. */}
          <div className="group/title relative">
            <input
              ref={track(titles.current, item.key)}
              aria-label={`Title for ${targetName(item)}`}
              value={item.label}
              placeholder={`Title (default: ${targetName(item)})`}
              maxLength={100}
              onChange={(event) =>
                onChange(
                  items.map((other) =>
                    other.key === item.key ? { ...other, label: event.target.value } : other,
                  ),
                )
              }
              className="-ml-1.5 h-7 w-[calc(100%+0.375rem)] min-w-0 rounded-md border border-transparent bg-transparent pr-7 pl-1.5 text-sm font-medium outline-none transition-[border-color,box-shadow] duration-150 placeholder:font-normal placeholder:text-muted-foreground hover:border-input focus:border-ring focus:ring-3 focus:ring-ring/50"
            />
            <Pencil
              aria-hidden
              className="pointer-events-none absolute top-1/2 right-2 size-3 -translate-y-1/2 text-muted-foreground opacity-0 transition-opacity duration-150 group-focus-within/title:opacity-0 group-hover/title:opacity-100"
            />
          </div>
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            {target.kind === "link" ? (
              <>
                <Link2 className="size-3 shrink-0" />
                <span className="truncate">{target.short_url.replace(/^https?:\/\//, "")}</span>
              </>
            ) : (
              <>
                <Plus className="size-3 shrink-0" />
                <span className="truncate">New short link to {target.url}</span>
              </>
            )}
          </span>
        </div>
        <MoveMenu
          name={item.label || targetName(item)}
          destinations={destinations.map((d) => ({
            ...d,
            current: d.key === containerOf(item.key),
          }))}
          onMove={(to) => onChange(moveInto(items, item.key, to))}
        />
        <IconButton
          icon={X}
          label={`Remove ${item.label || targetName(item)}`}
          onClick={() => onChange(items.filter((other) => other.key !== item.key))}
        />
      </li>
    )
  }

  function box(node: OutlineNode): ReactNode {
    const item = items[node.index]
    if (item.target.kind !== "heading") return null
    const name = boxName(node.key)
    const holdsHeadings = canHoldHeadings(node)
    const empty = node.entries.length === 0
    return (
      <li
        key={item.key}
        {...dragProps(item.key)}
        className={cn(
          "relative flex flex-col rounded-xl border transition-[opacity,box-shadow] duration-150",
          node.folder ? "bg-muted/50" : "bg-muted/20",
          dragging === item.key && "opacity-50",
          (marked(item.key, "first") || marked(item.key, "last")) && "ring-2 ring-ring/60",
          marked(item.key, "before") && LINE_ABOVE,
          marked(item.key, "after") && LINE_BELOW,
        )}
      >
        {/* The header takes drops: its top half lands before this box, its bottom half first
            inside it, or after it when what's dragged can't go inside. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer drop target only; the handle's arrow keys do the same moves from the keyboard. */}
        <div
          className="flex items-center gap-2 py-1.5 pr-1.5 pl-1"
          onDragOver={(event) => {
            if (!draggedItem || draggedItem.key === item.key) return
            if (half(event) === "before") return offer(event, { key: item.key, at: "before" })
            const first: Drop = { key: item.key, at: "first" }
            offer(event, fits(first) ? first : { key: item.key, at: "after" })
          }}
          onDrop={land}
        >
          {handle(item, (step) => onChange(stepEntry(items, item.key, step)))}
          <HeadingFields
            item={item}
            target={item.target}
            sectionUrl={pageUrl ? `${pageUrl}#${anchors.get(item.key)}` : undefined}
            inputRef={track(titles.current, item.key)}
            onChange={(next) =>
              onChange(items.map((other) => (other.key === item.key ? next : other)))
            }
          />
          <MoveMenu
            name={name}
            destinations={destinations
              .filter((d) => d.key === null || (d.folder && !within(d.key, node)))
              .map((d) => ({
                ...d,
                current: d.key === (node.parent?.key ?? null),
                disabled: !canPlace(items, item.key, d.key),
              }))}
            onMove={(to) => onChange(moveInto(items, item.key, to))}
          />
          <IconButton
            icon={X}
            label={empty ? `Remove ${name}` : `Remove ${name} and everything in it`}
            onClick={() => onChange(removeBlock(items, item.key))}
          />
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer drop target only; the Move to menu does the same from the keyboard. */}
        <div
          className="flex flex-col gap-2 border-t p-2 pl-5"
          onDragOver={(event) => {
            if (draggedItem && draggedItem.key !== item.key)
              offer(event, { key: item.key, at: "last" })
          }}
          onDrop={land}
        >
          {node.entries.length ? (
            <ol className="flex flex-col gap-2">{node.entries.map(entry)}</ol>
          ) : null}
          {empty && openBox !== node.key ? (
            <p className="px-1 text-xs text-muted-foreground">
              Empty. Add a link{holdsHeadings ? ", a section or a folder" : ""}, or drag one here.
            </p>
          ) : null}
          {openBox === node.key ? (
            <AddItem
              title={`Add to ${name}`}
              domainId={domainId}
              disabled={full}
              onClose={() => setAddTo(null)}
              onAdd={(next) => add(insertItem(items, node.key, next), next.key)}
              onHeading={
                holdsHeadings
                  ? (next) => add(insertItem(items, node.key, next), next.key)
                  : undefined
              }
            />
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="cursor-pointer self-start text-muted-foreground"
              onClick={() => setAddTo(node.key)}
            >
              <Plus />
              Add to {name}
            </Button>
          )}
        </div>
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No items yet. Add a link, a section or a folder below.
        </p>
      ) : null}
      {outline.entries.length ? (
        <ol className="flex flex-col gap-2">{outline.entries.map(entry)}</ol>
      ) : null}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer drop target only; the Move to menu does the same from the keyboard. */}
      <div
        className={cn(
          "relative flex flex-col gap-2 rounded-lg",
          marked(null, "last") && LINE_ABOVE,
        )}
        onDragOver={(event) => offer(event, { key: null, at: "last" })}
        onDrop={land}
      >
        {openBox === null ? (
          <AddItem
            title={items.length ? "Add to the top level" : "Add an item"}
            domainId={domainId}
            disabled={full}
            onAdd={(next) => add(insertItem(items, null, next), next.key)}
            onHeading={(next) => add(insertItem(items, null, next), next.key)}
          />
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="cursor-pointer self-start text-muted-foreground"
            onClick={() => setAddTo(null)}
          >
            <Plus />
            Add to the top level
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * A Heading's row: its text, how its Section lays out, whether it folds away
 * (not a Folder, which opens to its own view instead), how deep it nests, and
 * a link straight to it. The text is required; Save stays disabled while it is
 * blank. The link is offered only once the tree is saved as shown, since
 * before that the anchor may not exist on the live page.
 */
function HeadingFields({
  item,
  target,
  sectionUrl,
  inputRef,
  onChange,
}: {
  item: ItemDraft
  target: Extract<ItemDraft["target"], { kind: "heading" }>
  /** The live page's URL with this Section's anchor; absent until saved. */
  sectionUrl?: string
  inputRef: (el: HTMLInputElement | null) => void
  onChange: (item: ItemDraft) => void
}) {
  const switchId = useId()
  const setTarget = (patch: Partial<typeof target>) =>
    onChange({ ...item, target: { ...target, ...patch } })
  const folder = target.layout === "folder"
  const icons = target.layout === "icons"
  const name = folder ? "Folder name" : "Section title"
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
      <div className="flex min-w-0 items-center gap-1">
        {folder ? (
          <Folder aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        ) : icons ? (
          <AtSign aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <List aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        <input
          ref={inputRef}
          aria-label={name}
          aria-invalid={!item.label.trim() || undefined}
          value={item.label}
          placeholder={name}
          maxLength={100}
          onChange={(event) => onChange({ ...item, label: event.target.value })}
          className="h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-sm font-semibold outline-none transition-[border-color,box-shadow] duration-150 placeholder:font-normal placeholder:text-muted-foreground hover:border-input focus:border-ring focus:ring-3 focus:ring-ring/50"
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <Segmented
          label="Section layout"
          value={target.layout}
          options={SECTION_LAYOUTS}
          onChange={(layout) => setTarget({ layout })}
        />
        {icons ? (
          <span className="text-xs text-muted-foreground">
            {target.depth === 0 ? "Shown as icons under your picture" : "Shown as a row of icons"}
          </span>
        ) : folder ? null : (
          <label
            htmlFor={switchId}
            className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground"
          >
            <Switch
              id={switchId}
              size="sm"
              checked={target.collapsible}
              onCheckedChange={(on) => setTarget({ collapsible: on })}
              className="cursor-pointer"
            />
            Collapsible
          </label>
        )}
        <span className="ml-auto">
          {sectionUrl ? (
            <CopyButton value={sectionUrl} label="Copy link" />
          ) : (
            <span className="text-xs text-muted-foreground">Save to copy its link</span>
          )}
        </span>
      </div>
    </div>
  )
}

/** The insertion line a drop target shows, centred in the 8px gap beside it. */
const LINE_ABOVE =
  "before:pointer-events-none before:absolute before:inset-x-2 before:-top-[5px] before:h-0.5 before:rounded-full before:bg-ring"
const LINE_BELOW =
  "after:pointer-events-none after:absolute after:inset-x-2 after:-bottom-[5px] after:h-0.5 after:rounded-full after:bg-ring"

/** A place an Item can move to: a box, or the top level (`key` null). */
type Destination = {
  key: string | null
  name: string
  depth: number
  folder: boolean
  icons: boolean
}

/**
 * Moves an Item or a box to another box in one step, without dragging. The
 * destinations read as the tree they are: each indented by how deep it sits,
 * the current one checked, and the ones it can't go to (too deep) disabled.
 */
function MoveMenu({
  name,
  destinations,
  onMove,
}: {
  name: string
  destinations: (Destination & { current?: boolean; disabled?: boolean })[]
  onMove: (key: string | null) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton icon={FolderInput} label={`Move ${name} to…`} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto max-w-72 min-w-52">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Move to</DropdownMenuLabel>
        {destinations.map((destination) => (
          <DropdownMenuItem
            key={destination.key ?? "top"}
            disabled={destination.current || destination.disabled}
            onSelect={() => onMove(destination.key)}
            style={{ paddingLeft: `${0.375 + destination.depth * 0.875}rem` }}
          >
            {destination.key === null ? (
              <ListTree className="text-muted-foreground" />
            ) : destination.folder ? (
              <Folder className="text-muted-foreground" />
            ) : destination.icons ? (
              <AtSign className="text-muted-foreground" />
            ) : (
              <List className="text-muted-foreground" />
            )}
            <span className="truncate">{destination.name}</span>
            {destination.current ? (
              <Check aria-label="Current" className="ml-auto text-muted-foreground" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Adds to one box: pick an existing short link on the tree's Domain, or paste
 * a URL; in a box that can hold them, start a Folder or a Section too.
 */
function AddItem({
  title,
  domainId,
  disabled,
  onAdd,
  onHeading,
  onClose,
}: {
  /** Names the box the Items go into. */
  title: string
  domainId: string
  disabled: boolean
  onAdd: (item: ItemDraft) => void
  /** Adds a Folder or Section; absent where none can go, such as inside a Section. */
  onHeading?: (item: ItemDraft & { target: { kind: "heading" } }) => void
  /** Closes the panel; absent on the top level's, which stays open. */
  onClose?: () => void
}) {
  const [url, setUrl] = useState("")
  const urlId = useId()

  function addUrl(event: FormEvent) {
    event.preventDefault()
    const value = url.trim()
    if (!value) return
    onAdd({
      key: crypto.randomUUID(),
      label: "",
      target: { kind: "url", url: withScheme(value), depth: 0 },
    })
    setUrl("")
  }

  if (disabled) {
    return (
      <p className="text-xs text-muted-foreground">
        A link tree holds at most {LINK_TREE_MAX_ITEMS} items.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-background p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-muted-foreground">{title}</span>
        <div className="-my-1 flex shrink-0 items-center gap-1">
          {onHeading
            ? (["folder", "list"] as const).map((layout) => (
                <Button
                  key={layout}
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="cursor-pointer"
                  onClick={() =>
                    onHeading({
                      key: crypto.randomUUID(),
                      label: "",
                      target: { kind: "heading", collapsible: false, layout, depth: 0 },
                    })
                  }
                >
                  {layout === "folder" ? <Folder /> : <Plus />}
                  {layout === "folder" ? "Folder" : "Section"}
                </Button>
              ))
            : null}
          {onClose ? (
            <IconButton icon={X} label="Close" className="size-7" onClick={onClose} />
          ) : null}
        </div>
      </div>
      <LinkFilter
        value=""
        name=""
        type="redirect"
        status="active"
        domainId={domainId || undefined}
        placeholder="Search your short links"
        className="relative"
        fieldClassName="w-full text-sm"
        onSelect={(id, name, link) =>
          onAdd({
            key: crypto.randomUUID(),
            label: "",
            target: {
              kind: "link",
              id,
              name,
              short_url: link.short_url,
              domain_id: link.domain_id,
              icon_url: link.icon_url,
              thumbnail_url: link.thumbnail_url,
              depth: 0,
            },
          })
        }
      />
      <div aria-hidden className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
      <form onSubmit={addUrl} className="flex gap-2">
        <label htmlFor={urlId} className="sr-only">
          Or paste a URL
        </label>
        <Input
          id={urlId}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Paste a URL to shorten it"
          className="h-9 min-w-0 bg-background"
        />
        <Button
          type="submit"
          variant="outline"
          className="h-9 cursor-pointer"
          disabled={!url.trim()}
        >
          Add
        </Button>
      </form>
    </div>
  )
}

/**
 * The page exactly as visitors will get it: the shared renderer's HTML in a
 * sandboxed frame. The sandbox allows neither scripts nor popups, and the
 * injected `<base target="_blank">` turns every Item click into a blocked
 * popup, so the preview stays put while still scrolling and showing hover.
 * Its `href` is the frame's own address: a srcdoc frame otherwise resolves
 * links against this page, so a Folder's `#anchor` would load the Client UI
 * inside the phone instead of opening the Folder. The injected style hides
 * the frame's scrollbar; the preview still scrolls.
 */
function PhonePreview({ page }: { page: LinkTreePage }) {
  const html = LinkTreeUtil.renderPage(page).replace(
    "<head>",
    // The phone frame scrolls without a visible scrollbar, as a phone does.
    '<head><base href="about:srcdoc" target="_blank"><style>html{scrollbar-width:none}html::-webkit-scrollbar{display:none}</style>',
  )
  return (
    <div className="mx-auto w-[300px] overflow-hidden rounded-[28px] border-[6px] border-foreground/90 bg-background shadow-panel">
      <iframe
        title="Link tree preview"
        srcDoc={html}
        sandbox=""
        // Fits the visible area under the page header, so the pinned phone is never cut off.
        className="block h-[min(560px,calc(100vh-15rem))] min-h-80 w-full"
      />
    </div>
  )
}

function draftFrom(tree: LinkTree | undefined, mode: "create" | "edit"): Draft {
  return {
    domain_id: tree?.domain_id ?? "",
    slug: mode === "edit" ? (tree?.slug ?? "") : randomSlug(),
    name: tree ? (mode === "create" ? `${tree.name ?? ""} copy`.trim() : (tree.name ?? "")) : "",
    description: tree?.description ?? "",
    image_url: tree?.tree.image_url ?? "",
    appearance: tree?.tree.appearance ?? "auto",
    accent: tree?.tree.accent ?? LINK_TREE_DEFAULT_ACCENT,
    button_style: tree?.tree.button_style ?? "filled",
    tags: tree?.tags ?? [],
    items: (tree?.tree.items ?? []).flatMap((item): ItemDraft[] => {
      if (item.type === "heading") {
        return [
          {
            key: item.id,
            label: item.label,
            target: {
              kind: "heading",
              collapsible: item.collapsible,
              layout: item.layout,
              depth: item.depth,
            },
          },
        ]
      }
      if (item.link.status !== "active") return []
      return [
        {
          key: item.id,
          // The stored title, always: a saved Item shows what visitors see, not a placeholder.
          label: item.label,
          target: {
            kind: "link",
            id: item.link.id,
            name: item.link.name ?? item.link.slug,
            short_url: item.link.short_url,
            domain_id: tree?.domain_id ?? "",
            icon_url: item.link.icon_url,
            thumbnail_url: item.link.thumbnail_url,
            depth: item.depth,
          },
        },
      ]
    }),
  }
}

/** What an Item shows when its label is left empty, as the server will name it. */
function targetName(item: ItemDraft): string {
  if (item.target.kind === "heading") return item.label.trim() || "section"
  if (item.target.kind === "link") return item.target.name
  try {
    return new URL(item.target.url).host
  } catch {
    return item.target.url
  }
}

function itemInput(item: ItemDraft): LinkTreeItemInput {
  if (item.target.kind === "heading") {
    return {
      heading: item.label.trim(),
      collapsible: item.target.collapsible,
      layout: item.target.layout,
      depth: item.target.depth,
    }
  }
  const label = item.label.trim() || undefined
  return item.target.kind === "link"
    ? { link_id: item.target.id, label, depth: item.target.depth }
    : { url: item.target.url, label, depth: item.target.depth }
}

function previewPage(draft: Draft): LinkTreePage {
  return {
    title: draft.name.trim() || "Untitled",
    description: draft.description.trim() || null,
    image_url: draft.image_url.trim() ? withScheme(draft.image_url.trim()) : null,
    appearance: draft.appearance,
    accent: HEX.test(draft.accent) ? draft.accent : LINK_TREE_DEFAULT_ACCENT,
    button_style: draft.button_style,
    items: draft.items.map((item) =>
      item.target.kind === "heading"
        ? {
            heading: item.label.trim() || (item.target.layout === "folder" ? "Folder" : "Section"),
            collapsible: item.target.collapsible,
            layout: item.target.layout,
            depth: item.target.depth,
          }
        : {
            label: item.label.trim() || targetName(item),
            url: item.target.kind === "link" ? item.target.short_url : item.target.url,
            icon: item.target.kind === "link" ? item.target.icon_url : null,
            image: item.target.kind === "link" ? item.target.thumbnail_url : null,
            depth: item.target.depth,
          },
    ),
  }
}

/**
 * Lowers each entry to the deepest the entries before it allow
 * (`LinkTreeUtil.placeItems`), after a move, a removal or a layout change
 * takes its Folder away, so the draft never holds a nesting the server would refuse.
 */
function placeItems(items: ItemDraft[]): ItemDraft[] {
  const placed = LinkTreeUtil.placeItems(
    items.map(({ target }) =>
      target.kind === "heading"
        ? { layout: target.layout, depth: target.depth }
        : { depth: target.depth },
    ),
  )
  return items.map((item, i) =>
    item.target.depth === placed[i].depth
      ? item
      : { ...item, target: { ...item.target, depth: placed[i].depth } },
  )
}
