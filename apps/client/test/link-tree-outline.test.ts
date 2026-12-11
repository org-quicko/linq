import { expect, test } from "bun:test"
import type { LinkTreeSectionLayout } from "@linq/shared"
import {
  applyDrop,
  buildOutline,
  canMoveBlockTo,
  insertHeading,
  insertLink,
  moveBlockTo,
  moveLinkInto,
  moveLinkTo,
  type OutlineItem,
  removeBlock,
  swapBlock,
} from "../lib/link-tree-outline.ts"

const link = (key: string): OutlineItem => ({ key, target: { kind: "link" } })
const heading = (
  key: string,
  depth: number,
  layout: LinkTreeSectionLayout = "folder",
): OutlineItem => ({
  key,
  target: { kind: "heading", depth, layout },
})
const keys = (items: OutlineItem[]) => items.map((item) => item.key).join(" ")
const depths = (items: OutlineItem[]) =>
  items
    .map((item) => (item.target.kind === "heading" ? `${item.key}@${item.target.depth}` : item.key))
    .join(" ")

// top · F1(folder) [a, F2(folder) [b, S3(list) [c]]] · S4(list) [d]
const tree = [
  link("top"),
  heading("F1", 0),
  link("a"),
  heading("F2", 1),
  link("b"),
  heading("S3", 2, "list"),
  link("c"),
  heading("S4", 0, "list"),
  link("d"),
]

test("the outline puts each link in the box of the heading above it", () => {
  const o = buildOutline(tree)
  expect(o.links).toEqual([0])
  expect(o.nodes.map((n) => n.key)).toEqual(["F1", "S4"])
  const s3 = o.byKey.get("S3")!
  expect(s3.links).toEqual([6])
  expect(s3.parent?.key).toBe("F2")
  expect(o.byKey.get("F1")!.end).toBe(7)
  expect(o.byKey.get("S4")!.end).toBe(9)
})

test("adding goes into the chosen box, not the end of the list", () => {
  expect(keys(insertLink(tree, "F1", link("new")))).toBe("top F1 a new F2 b S3 c S4 d")
  expect(keys(insertLink(tree, null, link("new")))).toBe("top new F1 a F2 b S3 c S4 d")
  expect(depths(insertHeading(tree, "F1", heading("H", 0, "list") as never))).toBe(
    "top F1@0 a F2@1 b S3@2 c H@1 S4@0 d",
  )
})

test("removing a box takes everything inside it", () => {
  expect(keys(removeBlock(tree, "F2"))).toBe("top F1 a S4 d")
})

test("swapping moves whole boxes among siblings", () => {
  expect(keys(swapBlock(tree, "S4", -1))).toBe("top S4 d F1 a F2 b S3 c")
  expect(swapBlock(tree, "S4", 1)).toBe(tree)
})

test("move to puts a box, and everything in it, at the end of the folder chosen", () => {
  const flat = [heading("A", 0), link("x"), heading("B", 0, "list"), link("y")]
  expect(depths(moveBlockTo(flat, "B", "A"))).toBe("A@0 x B@1 y")
  expect(depths(moveBlockTo(tree, "F2", null))).toBe("top F1@0 a S4@0 d F2@0 b S3@1 c")
  // Not into itself, not into a section, not where it already is.
  expect(canMoveBlockTo(tree, "F1", "F2")).toBe(false)
  expect(canMoveBlockTo(tree, "F2", "S4")).toBe(false)
  expect(canMoveBlockTo(tree, "F2", "F1")).toBe(false)
  // G is a folder, but F2 holds S3 at the deepest level, so it can't go a level deeper.
  const deep = [heading("F1", 0), heading("G", 1), heading("F2", 1), heading("S3", 2, "list")]
  expect(canMoveBlockTo(deep, "F2", "G")).toBe(false)
})

test("move to puts a link at the end of the box chosen", () => {
  expect(keys(moveLinkTo(tree, "d", "S3"))).toBe("top F1 a F2 b S3 c d S4")
  expect(keys(moveLinkTo(tree, "c", null))).toBe("top c F1 a F2 b S3 S4 d")
})

test("dropping a link on a box's header puts it first in that box", () => {
  expect(keys(moveLinkInto(tree, "d", "F2"))).toBe("top F1 a F2 d b S3 c S4")
})

test("a drop moves a link into a box, or a box beside a sibling, in one step", () => {
  // The bug report: a top-level link, dragged into one folder and then another.
  const flat = [link("web"), heading("Design", 0), link("d"), heading("Dev", 0), link("v")]
  expect(keys(applyDrop(flat, "web", { key: "Dev", at: "into" }))).toBe("Design d Dev web v")
  expect(keys(applyDrop(flat, "web", { key: "Dev", at: "end" }))).toBe("Design d Dev v web")
  expect(keys(applyDrop(flat, "web", { key: "d", at: "after" }))).toBe("Design d web Dev v")
  // Boxes move past any number of siblings, landing on the side chosen.
  expect(keys(applyDrop(tree, "S4", { key: "F1", at: "before" }))).toBe("top S4 d F1 a F2 b S3 c")
  expect(keys(applyDrop(tree, "F1", { key: "S4", at: "after" }))).toBe("top S4 d F1 a F2 b S3 c")
  expect(keys(applyDrop(tree, "F1", { key: "S4", at: "before" }))).toBe(keys(tree))
})
