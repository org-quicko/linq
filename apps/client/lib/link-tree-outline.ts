import { LINK_TREE_MAX_HEADING_DEPTH, type LinkTreeSectionLayout } from "@linq/shared"

/**
 * A Link Tree's Items are one flat list: a Link belongs to the Heading above
 * it, and a Heading's `depth` nests it in the Folder above it. The editor
 * draws that list as nested boxes, so what holds what is visible. This module
 * reads the list as that outline and makes every structural edit on the flat
 * list, so the saved shape never changes.
 */

type Heading = { kind: "heading"; depth: number; layout: LinkTreeSectionLayout }
export type OutlineItem = { key: string; target: Heading | { kind: "link" | "url" } }

/** A Heading and what it holds: its own Links, then the Headings nested in it. */
export type OutlineNode = {
  key: string
  /** The Heading's index in the flat list. */
  index: number
  /** One past the last index of its block: the Heading, its Links, its nested Headings. */
  end: number
  depth: number
  folder: boolean
  /** Indexes of its own Links, in order. */
  links: number[]
  children: OutlineNode[]
  parent: OutlineNode | null
}

/** The top level: Links before any Heading, then the top-level Headings. */
export type Outline = { links: number[]; nodes: OutlineNode[]; byKey: Map<string, OutlineNode> }

/** Reads a valid flat list (see `LinkTreeUtil.headingDepths`) as nested boxes. */
export function buildOutline(items: OutlineItem[]): Outline {
  const outline: Outline = { links: [], nodes: [], byKey: new Map() }
  const open: OutlineNode[] = []
  items.forEach((item, index) => {
    const target = item.target
    if (target.kind !== "heading") {
      ;(open.at(-1)?.links ?? outline.links).push(index)
      return
    }
    while (open.length && open[open.length - 1].depth >= target.depth) {
      ;(open.pop() as OutlineNode).end = index
    }
    const parent = open.at(-1) ?? null
    const node: OutlineNode = {
      key: item.key,
      index,
      end: items.length,
      depth: target.depth,
      folder: target.layout === "folder",
      links: [],
      children: [],
      parent,
    }
    ;(parent ? parent.children : outline.nodes).push(node)
    outline.byKey.set(item.key, node)
    open.push(node)
  })
  return outline
}

/** Adds a Link at the end of a box's own Links; `container` null is the top level. */
export function insertLink<T extends OutlineItem>(
  items: T[],
  container: string | null,
  item: T,
): T[] {
  const outline = buildOutline(items)
  const node = container ? outline.byKey.get(container) : undefined
  const at = node ? node.index + 1 + node.links.length : (outline.nodes[0]?.index ?? items.length)
  return [...items.slice(0, at), item, ...items.slice(at)]
}

/** Adds a Heading as the last thing in a Folder; `folder` null is the top level. */
export function insertHeading<T extends OutlineItem>(
  items: T[],
  folder: string | null,
  item: T & { target: Heading },
): T[] {
  const node = folder ? buildOutline(items).byKey.get(folder) : undefined
  const at = node ? node.end : items.length
  const placed = { ...item, target: { ...item.target, depth: node ? node.depth + 1 : 0 } }
  return [...items.slice(0, at), placed, ...items.slice(at)]
}

/** Whether a Folder can take a Heading inside it. */
export function canHoldHeadings(node: OutlineNode): boolean {
  return node.folder && node.depth < LINK_TREE_MAX_HEADING_DEPTH
}

/** Removes a Heading's whole box: it, its Links and everything nested in it. */
export function removeBlock<T extends OutlineItem>(items: T[], key: string): T[] {
  const node = buildOutline(items).byKey.get(key)
  return node ? [...items.slice(0, node.index), ...items.slice(node.end)] : items
}

/** Swaps a box with the one before (-1) or after (1) it in the same parent. */
export function swapBlock<T extends OutlineItem>(items: T[], key: string, step: -1 | 1): T[] {
  const outline = buildOutline(items)
  const node = outline.byKey.get(key)
  if (!node) return items
  const siblings = node.parent ? node.parent.children : outline.nodes
  const other = siblings[siblings.indexOf(node) + step]
  if (!other) return items
  const [first, second] = step === 1 ? [node, other] : [other, node]
  return [
    ...items.slice(0, first.index),
    ...items.slice(second.index, second.end),
    ...items.slice(first.index, first.end),
    ...items.slice(second.end),
  ]
}

/** The deepest Heading inside a box, itself included. */
function deepest(node: OutlineNode): number {
  return Math.max(node.depth, ...node.children.map(deepest))
}

/**
 * Whether a box can move into a Folder (`folder` null: the top level). Never
 * into itself or a box inside it, never where it already is, and never so
 * deep that a Heading inside it would pass `LINK_TREE_MAX_HEADING_DEPTH`.
 */
export function canMoveBlockTo(items: OutlineItem[], key: string, folder: string | null): boolean {
  const outline = buildOutline(items)
  const node = outline.byKey.get(key)
  if (!node) return false
  if (folder === null) return node.parent !== null
  const target = outline.byKey.get(folder)
  if (!target || !canHoldHeadings(target) || target === node.parent) return false
  for (let at: OutlineNode | null = target; at; at = at.parent) if (at === node) return false
  return deepest(node) - node.depth + target.depth + 1 <= LINK_TREE_MAX_HEADING_DEPTH
}

/** Moves a box, with everything inside it, to the end of a Folder or of the top level. */
export function moveBlockTo<T extends OutlineItem>(
  items: T[],
  key: string,
  folder: string | null,
): T[] {
  if (!canMoveBlockTo(items, key, folder)) return items
  const outline = buildOutline(items)
  const node = outline.byKey.get(key) as OutlineNode
  const depth = folder === null ? 0 : (outline.byKey.get(folder) as OutlineNode).depth + 1
  const block = shiftDepth(items, node.index, node.end, depth - node.depth).slice(
    node.index,
    node.end,
  )
  const rest = [...items.slice(0, node.index), ...items.slice(node.end)]
  const at =
    folder === null ? rest.length : (buildOutline(rest).byKey.get(folder) as OutlineNode).end
  return [...rest.slice(0, at), ...block, ...rest.slice(at)]
}

/** Moves a Link to the end of a box's own Links (`container` null: the top level). */
export function moveLinkTo<T extends OutlineItem>(
  items: T[],
  linkKey: string,
  container: string | null,
): T[] {
  const link = items.find((item) => item.key === linkKey)
  if (!link || link.target.kind === "heading") return items
  return insertLink(
    items.filter((item) => item.key !== linkKey),
    container,
    link,
  )
}

function shiftDepth<T extends OutlineItem>(items: T[], from: number, to: number, by: number): T[] {
  return items.map((item, i) =>
    i >= from && i < to && item.target.kind === "heading"
      ? { ...item, target: { ...item.target, depth: item.target.depth + by } }
      : item,
  )
}

/** Moves a Link to the top of a box's own Links, as dropping it on the box's header does. */
export function moveLinkInto<T extends OutlineItem>(
  items: T[],
  linkKey: string,
  container: string,
): T[] {
  const link = items.find((item) => item.key === linkKey)
  if (!link || link.target.kind === "heading") return items
  const rest = items.filter((item) => item.key !== linkKey)
  const node = buildOutline(rest).byKey.get(container)
  if (!node) return items
  return [...rest.slice(0, node.index + 1), link, ...rest.slice(node.index + 1)]
}

/** Where a drag would land: beside a Link or box, or first or last inside a box. */
export type Drop = { key: string; at: "before" | "after" | "into" | "end" }

/**
 * Applies a drop. A Link dropped beside another joins that one's box; on a
 * box, it goes first (its title) or last (its body). A box dropped beside a
 * sibling box moves there, everything in it with it.
 */
export function applyDrop<T extends OutlineItem>(items: T[], key: string, drop: Drop): T[] {
  if (drop.at === "into") return moveLinkInto(items, key, drop.key)
  if (drop.at === "end") return moveLinkTo(items, key, drop.key)
  const moved = items.find((item) => item.key === key)
  if (!moved) return items
  if (moved.target.kind !== "heading") {
    const rest = items.filter((item) => item.key !== key)
    const at = rest.findIndex((item) => item.key === drop.key) + (drop.at === "after" ? 1 : 0)
    return [...rest.slice(0, at), moved, ...rest.slice(at)]
  }
  // A box moves one sibling at a time, until it sits on the chosen side.
  let next = items
  for (;;) {
    const outline = buildOutline(next)
    const from = outline.byKey.get(key)
    const to = outline.byKey.get(drop.key)
    if (!from || !to || from.parent !== to.parent) return next
    const siblings = from.parent ? from.parent.children : outline.nodes
    const gap = siblings.indexOf(to) - siblings.indexOf(from)
    const step =
      gap > 0 ? (drop.at === "after" || gap > 1 ? 1 : 0) : drop.at === "before" || gap < -1 ? -1 : 0
    if (step === 0) return next
    next = swapBlock(next, key, step)
  }
}
