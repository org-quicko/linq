import { LINK_TREE_MAX_HEADING_DEPTH, type LinkTreeSectionLayout } from "@linq/shared"

/**
 * A Link Tree's Items are one flat list, each with a depth: a Heading's nests
 * it in the Folder above it, and a Link's puts it in the Section open above it
 * at that level, or at the top (`LinkTreeUtil.placeItems`). So Links and boxes
 * interleave at any level. The editor draws the list as nested boxes; this
 * module reads it as that outline and makes every structural edit on the flat
 * list, so the saved shape never changes.
 */

type Heading = { kind: "heading"; depth: number; layout: LinkTreeSectionLayout }
export type OutlineItem = { key: string; target: Heading | { kind: "link" | "url"; depth: number } }

/** A Heading and what it holds. */
export type OutlineNode = {
  key: string
  /** The Heading's index in the flat list. */
  index: number
  /** One past the last index of its block: the Heading and everything in it. */
  end: number
  depth: number
  folder: boolean
  /** Indexes of what it holds directly, Links and Headings, in order. */
  entries: number[]
  parent: OutlineNode | null
}

/** The top level's entries, every box by key, and the box each entry sits in (null: the top). */
export type Outline = {
  entries: number[]
  byKey: Map<string, OutlineNode>
  parentOf: Map<string, OutlineNode | null>
}

/** Reads a valid flat list (see `LinkTreeUtil.placeItems`) as nested boxes. */
export function buildOutline(items: OutlineItem[]): Outline {
  const outline: Outline = { entries: [], byKey: new Map(), parentOf: new Map() }
  // open[d]: the box an entry at depth d+1 sits in.
  const open: OutlineNode[] = []
  items.forEach((item, index) => {
    const depth = Math.min(item.target.depth, open.length)
    while (open.length > depth) (open.pop() as OutlineNode).end = index
    const parent = open.at(-1) ?? null
    ;(parent ? parent.entries : outline.entries).push(index)
    outline.parentOf.set(item.key, parent)
    if (item.target.kind !== "heading") return
    const node: OutlineNode = {
      key: item.key,
      index,
      end: items.length,
      depth,
      folder: item.target.layout === "folder",
      entries: [],
      parent,
    }
    outline.byKey.set(item.key, node)
    open.push(node)
  })
  return outline
}

/** Whether a Folder can take a Heading inside it. */
export function canHoldHeadings(node: OutlineNode): boolean {
  return node.folder && node.depth < LINK_TREE_MAX_HEADING_DEPTH
}

/** Where an entry's block ends: a box's end, or just past a Link. */
function blockEnd(outline: Outline, index: number, key: string): number {
  return outline.byKey.get(key)?.end ?? index + 1
}

/** The deepest Heading inside a box, itself included. */
function deepest(items: OutlineItem[], node: OutlineNode): number {
  let max = node.depth
  for (let i = node.index; i < node.end; i++) {
    const target = items[i].target
    if (target.kind === "heading") max = Math.max(max, target.depth)
  }
  return max
}

/**
 * Whether an entry can sit in a box (`container` null: the top level). A Link
 * fits in any box; a box only in a Folder, never inside itself, and never so
 * deep that a Heading in it would pass `LINK_TREE_MAX_HEADING_DEPTH`.
 */
export function canPlace(items: OutlineItem[], key: string, container: string | null): boolean {
  const outline = buildOutline(items)
  const index = items.findIndex((item) => item.key === key)
  if (index < 0) return false
  const target = container === null ? null : outline.byKey.get(container)
  if (container !== null && !target) return false
  // Never into itself or anything inside it.
  if (target && target.index >= index && target.index < blockEnd(outline, index, key)) return false
  const node = outline.byKey.get(key)
  if (!node) return true
  if (!target) return true
  if (!canHoldHeadings(target)) return false
  return deepest(items, node) - node.depth + target.depth + 1 <= LINK_TREE_MAX_HEADING_DEPTH
}

/** Takes an entry's block out, re-levelled to sit at `depth`. */
function lift<T extends OutlineItem>(items: T[], key: string, depth: number) {
  const outline = buildOutline(items)
  const index = items.findIndex((item) => item.key === key)
  const end = blockEnd(outline, index, key)
  const by = depth - items[index].target.depth
  const block = items
    .slice(index, end)
    .map((item) => ({ ...item, target: { ...item.target, depth: item.target.depth + by } }))
  return { block, rest: [...items.slice(0, index), ...items.slice(end)] }
}

/**
 * Moves an entry, with everything inside it, first or last into a box
 * (`container` null: the top level). Unchanged when it can't go there.
 */
export function moveInto<T extends OutlineItem>(
  items: T[],
  key: string,
  container: string | null,
  where: "first" | "last" = "last",
): T[] {
  if (!canPlace(items, key, container)) return items
  const depth = container === null ? 0 : (buildOutline(items).byKey.get(container)?.depth ?? 0) + 1
  const { block, rest } = lift(items, key, depth)
  const node = container === null ? null : buildOutline(rest).byKey.get(container)
  const at = node
    ? where === "first"
      ? node.index + 1
      : node.end
    : where === "first"
      ? 0
      : rest.length
  return [...rest.slice(0, at), ...block, ...rest.slice(at)]
}

/** Moves an entry just before or after another one, into that one's box. Unchanged when it can't go there. */
export function moveBeside<T extends OutlineItem>(
  items: T[],
  key: string,
  besideKey: string,
  side: "before" | "after",
): T[] {
  if (key === besideKey) return items
  const outline = buildOutline(items)
  const container = outline.parentOf.get(besideKey)
  if (container === undefined || !canPlace(items, key, container?.key ?? null)) return items
  // Never beside something inside itself.
  const index = items.findIndex((item) => item.key === key)
  const beside = items.findIndex((item) => item.key === besideKey)
  if (beside > index && beside < blockEnd(outline, index, key)) return items
  const { block, rest } = lift(items, key, container ? container.depth + 1 : 0)
  const at = rest.findIndex((item) => item.key === besideKey)
  const end = side === "before" ? at : blockEnd(buildOutline(rest), at, besideKey)
  return [...rest.slice(0, end), ...block, ...rest.slice(end)]
}

/** Moves an entry one place up (-1) or down (1) among what its box holds. */
export function stepEntry<T extends OutlineItem>(items: T[], key: string, step: -1 | 1): T[] {
  const outline = buildOutline(items)
  const parent = outline.parentOf.get(key)
  if (parent === undefined) return items
  const siblings = parent ? parent.entries : outline.entries
  const at = siblings.findIndex((index) => items[index].key === key)
  const other = siblings[at + step]
  if (other === undefined) return items
  return moveBeside(items, key, items[other].key, step === 1 ? "after" : "before")
}

/** Adds an entry as the last thing in a box (`container` null: the top level). */
export function insertItem<T extends OutlineItem>(
  items: T[],
  container: string | null,
  item: T,
): T[] {
  const node = container === null ? null : buildOutline(items).byKey.get(container)
  const at = node ? node.end : items.length
  const placed = { ...item, target: { ...item.target, depth: node ? node.depth + 1 : 0 } }
  return [...items.slice(0, at), placed, ...items.slice(at)]
}

/** Removes an entry and, for a box, everything inside it. */
export function removeBlock<T extends OutlineItem>(items: T[], key: string): T[] {
  const index = items.findIndex((item) => item.key === key)
  if (index < 0) return items
  const end = blockEnd(buildOutline(items), index, key)
  return [...items.slice(0, index), ...items.slice(end)]
}

/** Where a drag would land: beside an entry, or first or last inside a box (`key` null: the top level). */
export type Drop =
  | { key: string; at: "before" | "after" }
  | { key: string | null; at: "first" | "last" }

/** Applies a drop; unchanged when the entry can't go there. */
export function applyDrop<T extends OutlineItem>(items: T[], key: string, drop: Drop): T[] {
  return drop.at === "first" || drop.at === "last"
    ? moveInto(items, key, drop.key, drop.at)
    : moveBeside(items, key, drop.key, drop.at)
}
