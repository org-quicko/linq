import { expect, test } from "bun:test"
import type { LinkTreeSectionLayout } from "@linq/shared"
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
const heading = (
  key: string,
  depth: number,
  layout: LinkTreeSectionLayout = "folder",
): OutlineItem => ({ key, target: { kind: "heading", depth, layout } })
const show = (items: OutlineItem[]) =>
  items.map((item) => `${item.key}@${item.target.depth}`).join(" ")

// top · F1 [a, F2 [b, S3(list) [c]], e] · S4(list) [d] · z
const tree = [
  link("top", 0),
  heading("F1", 0),
  link("a", 1),
  heading("F2", 1),
  link("b", 2),
  heading("S3", 2, "list"),
  link("c", 3),
  link("e", 1),
  heading("S4", 0, "list"),
  link("d", 1),
  link("z", 0),
]

test("the outline interleaves links and boxes at every level", () => {
  const outline = buildOutline(tree)
  const at = (indexes: number[]) => indexes.map((i) => tree[i].key).join(" ")
  expect(at(outline.entries)).toBe("top F1 S4 z")
  expect(at(outline.byKey.get("F1")?.entries ?? [])).toBe("a F2 e")
  expect(at(outline.byKey.get("F2")?.entries ?? [])).toBe("b S3")
  expect(outline.byKey.get("F1")?.end).toBe(8)
  expect(outline.parentOf.get("e")?.key).toBe("F1")
  expect(outline.parentOf.get("z")).toBeNull()
})

test("link beside link, and link beside a folder, at any level", () => {
  // link–link: z between top and F1, at the top level.
  expect(show(moveBeside(tree, "z", "F1", "before"))).toBe(
    "top@0 z@0 F1@0 a@1 F2@1 b@2 S3@2 c@3 e@1 S4@0 d@1",
  )
  // link–folder: d after F2 inside F1, between F2 and e.
  expect(show(moveBeside(tree, "d", "F2", "after"))).toBe(
    "top@0 F1@0 a@1 F2@1 b@2 S3@2 c@3 d@1 e@1 S4@0 z@0",
  )
  // Out of a section to the top level, after a folder.
  expect(show(moveBeside(tree, "c", "F1", "after"))).toBe(
    "top@0 F1@0 a@1 F2@1 b@2 S3@2 e@1 c@0 S4@0 d@1 z@0",
  )
})

test("folder beside link, and folder beside folder, carrying everything inside", () => {
  // folder–link: F2 between top and F1 at the top level, re-levelled.
  expect(show(moveBeside(tree, "F2", "top", "after"))).toBe(
    "top@0 F2@0 b@1 S3@1 c@2 F1@0 a@1 e@1 S4@0 d@1 z@0",
  )
  // folder–folder: S4 before F1.
  expect(show(moveBeside(tree, "S4", "F1", "before"))).toBe(
    "top@0 S4@0 d@1 F1@0 a@1 F2@1 b@2 S3@2 c@3 e@1 z@0",
  )
  // A box between two links inside a folder.
  expect(show(moveBeside(tree, "S4", "a", "after"))).toBe(
    "top@0 F1@0 a@1 S4@1 d@2 F2@1 b@2 S3@2 c@3 e@1 z@0",
  )
})

test("a box never lands in a section, inside itself, or past the deepest level", () => {
  // Beside a link that sits in a section: the box would be in the section.
  expect(moveBeside(tree, "S4", "c", "after")).toBe(tree)
  // Inside itself.
  expect(moveBeside(tree, "F1", "b", "before")).toBe(tree)
  expect(canPlace(tree, "F1", "F2")).toBe(false)
  // F2 holds S3 at the deepest level, so it can't go a level deeper.
  const deep = [heading("A", 0), heading("G", 1), heading("F2", 1), heading("S3", 2, "list")]
  expect(canPlace(deep, "F2", "G")).toBe(false)
  // A link fits in any box.
  expect(canPlace(tree, "z", "S3")).toBe(true)
})

test("into a box, first or last, and back to the top", () => {
  expect(show(moveInto(tree, "z", "F2", "first"))).toBe(
    "top@0 F1@0 a@1 F2@1 z@2 b@2 S3@2 c@3 e@1 S4@0 d@1",
  )
  expect(show(moveInto(tree, "top", "S4"))).toBe(
    "F1@0 a@1 F2@1 b@2 S3@2 c@3 e@1 S4@0 d@1 top@1 z@0",
  )
  expect(show(moveInto(tree, "F2", null))).toBe("top@0 F1@0 a@1 e@1 S4@0 d@1 z@0 F2@0 b@1 S3@1 c@2")
  expect(applyDrop(tree, "z", { key: "S3", at: "last" })).toEqual(moveInto(tree, "z", "S3"))
})

test("arrow keys step an entry past its neighbour, link or box", () => {
  expect(show(stepEntry(tree, "e", -1))).toBe("top@0 F1@0 a@1 e@1 F2@1 b@2 S3@2 c@3 S4@0 d@1 z@0")
  expect(show(stepEntry(tree, "F1", 1))).toBe("top@0 S4@0 d@1 F1@0 a@1 F2@1 b@2 S3@2 c@3 e@1 z@0")
  expect(stepEntry(tree, "top", -1)).toBe(tree)
})

test("adding and removing", () => {
  expect(show(insertItem(tree, "F2", link("n", 0)))).toBe(
    "top@0 F1@0 a@1 F2@1 b@2 S3@2 c@3 n@2 e@1 S4@0 d@1 z@0",
  )
  expect(show(insertItem(tree, null, heading("N", 3)))).toBe(`${show(tree)} N@0`)
  expect(show(removeBlock(tree, "F2"))).toBe("top@0 F1@0 a@1 e@1 S4@0 d@1 z@0")
})
