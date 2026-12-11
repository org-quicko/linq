import { expect, test } from "bun:test"
import {
  applyDrop,
  buildOutline,
  canPlace,
  insertItem,
  moveBeside,
  moveInto,
  type OutlineItem,
  removeBlock,
  stepEntry,
} from "../lib/link-tree-outline.ts"

const link = (key: string, depth: number): OutlineItem => ({ key, target: { kind: "link", depth } })
const group = (key: string): OutlineItem => ({
  key,
  target: { kind: "heading", depth: 0, layout: "list" },
})
const show = (items: OutlineItem[]) =>
  items.map((item) => `${item.key}@${item.target.depth}`).join(" ")

// top · G1 [a, b] · mid · G2 [c] · z
const tree = [
  link("top", 0),
  group("G1"),
  link("a", 1),
  link("b", 1),
  link("mid", 0),
  group("G2"),
  link("c", 1),
  link("z", 0),
]

test("the outline interleaves top-level links and groups", () => {
  const outline = buildOutline(tree)
  const at = (indexes: number[]) => indexes.map((i) => tree[i].key).join(" ")
  expect(at(outline.entries)).toBe("top G1 mid G2 z")
  expect(at(outline.byKey.get("G1")?.entries ?? [])).toBe("a b")
  expect(outline.byKey.get("G1")?.end).toBe(4)
  expect(outline.parentOf.get("b")?.key).toBe("G1")
  expect(outline.parentOf.get("mid")).toBeNull()
})

test("a link moves beside a link or a group, in a group or at the top level", () => {
  // link–link inside a group.
  expect(show(moveBeside(tree, "z", "a", "after"))).toBe("top@0 G1@0 a@1 z@1 b@1 mid@0 G2@0 c@1")
  // link–group: out of G1, after G2's block, at the top level.
  expect(show(moveBeside(tree, "a", "G2", "after"))).toBe("top@0 G1@0 b@1 mid@0 G2@0 c@1 a@0 z@0")
  // link–group: before G1.
  expect(show(moveBeside(tree, "c", "G1", "before"))).toBe("top@0 c@0 G1@0 a@1 b@1 mid@0 G2@0 z@0")
})

test("a group moves beside top-level links and groups, carrying its links", () => {
  // group–link.
  expect(show(moveBeside(tree, "G2", "top", "before"))).toBe(
    "G2@0 c@1 top@0 G1@0 a@1 b@1 mid@0 z@0",
  )
  // group–group.
  expect(show(moveBeside(tree, "G2", "G1", "before"))).toBe("top@0 G2@0 c@1 G1@0 a@1 b@1 mid@0 z@0")
})

test("a group never goes inside another group", () => {
  expect(moveBeside(tree, "G2", "a", "after")).toBe(tree)
  expect(canPlace(tree, "G2", "G1")).toBe(false)
  expect(canPlace(tree, "G2", null)).toBe(true)
  expect(canPlace(tree, "z", "G1")).toBe(true)
})

test("into a group, first or last, and back to the top", () => {
  expect(show(moveInto(tree, "z", "G1", "first"))).toBe("top@0 G1@0 z@1 a@1 b@1 mid@0 G2@0 c@1")
  expect(show(moveInto(tree, "top", "G2"))).toBe("G1@0 a@1 b@1 mid@0 G2@0 c@1 top@1 z@0")
  expect(show(moveInto(tree, "a", null))).toBe("top@0 G1@0 b@1 mid@0 G2@0 c@1 z@0 a@0")
  expect(applyDrop(tree, "z", { key: "G2", at: "last" })).toEqual(moveInto(tree, "z", "G2"))
})

test("arrow keys step an entry past its neighbour", () => {
  expect(show(stepEntry(tree, "b", -1))).toBe("top@0 G1@0 b@1 a@1 mid@0 G2@0 c@1 z@0")
  expect(show(stepEntry(tree, "G1", 1))).toBe("top@0 mid@0 G1@0 a@1 b@1 G2@0 c@1 z@0")
  expect(stepEntry(tree, "top", -1)).toBe(tree)
})

test("adding and removing", () => {
  expect(show(insertItem(tree, "G1", link("n", 0)))).toBe(
    "top@0 G1@0 a@1 b@1 n@1 mid@0 G2@0 c@1 z@0",
  )
  expect(show(insertItem(tree, null, group("N")))).toBe(`${show(tree)} N@0`)
  expect(show(removeBlock(tree, "G1"))).toBe("top@0 mid@0 G2@0 c@1 z@0")
})
