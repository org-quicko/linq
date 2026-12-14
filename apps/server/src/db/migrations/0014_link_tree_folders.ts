import { type Kysely, sql } from "kysely"

/**
 * Adds Folders to Link Trees: a fourth Section layout, `folder`, and a `depth`
 * on each Heading that nests it inside the Folder before it. The list stays
 * one ordered list, a tree written out in order, so reordering is still a
 * single write. Which depths are allowed depends on the Headings before each
 * one, so the app checks that; the database only keeps Items at depth 0.
 * Every existing row gets depth 0, so no page changes. See resources/docs/adr/0024.
 * One statement per entry, because PGlite rejects multi-statement queries.
 */
const statements = [
  `ALTER TABLE link_tree_items DROP CONSTRAINT link_tree_items_layout_check`,
  `ALTER TABLE link_tree_items ADD CONSTRAINT link_tree_items_layout_check CHECK (layout IN ('list', 'grid', 'carousel', 'folder'))`,
  `ALTER TABLE link_tree_items ADD COLUMN depth smallint DEFAULT 0 NOT NULL CONSTRAINT link_tree_items_depth_check CHECK (depth >= 0)`,
  `ALTER TABLE link_tree_items ADD CONSTRAINT link_tree_items_depth_heading_check CHECK (link_id IS NULL OR depth = 0)`,
]

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db)
}
