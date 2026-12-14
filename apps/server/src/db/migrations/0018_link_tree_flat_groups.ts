import { type Kysely, sql } from "kysely"

/**
 * Removes the Folder and icons layouts, so Groups (Headings) no longer nest:
 * every Heading sits at the top level, and a Link is in the Group above it
 * (depth 1) or at the top level (0). Folders and icons rows become list
 * Groups; a Link nested anywhere joins the Group just above it, so every Link
 * stays on the page. See resources/docs/adr/0024.
 * One statement per entry, because PGlite rejects multi-statement queries.
 */
const statements = [
  `UPDATE link_tree_items SET layout = 'list' WHERE layout IN ('folder', 'icons')`,
  `UPDATE link_tree_items SET depth = 0 WHERE link_id IS NULL`,
  `UPDATE link_tree_items SET depth = 1 WHERE link_id IS NOT NULL AND depth > 1`,
  `ALTER TABLE link_tree_items DROP CONSTRAINT link_tree_items_layout_check`,
  `ALTER TABLE link_tree_items ADD CONSTRAINT link_tree_items_layout_check CHECK (layout IN ('list', 'grid', 'carousel'))`,
  `ALTER TABLE link_tree_items ADD CONSTRAINT link_tree_items_depth_level_check CHECK (depth <= 1 AND (link_id IS NOT NULL OR depth = 0))`,
]

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db)
}
