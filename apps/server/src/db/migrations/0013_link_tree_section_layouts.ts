import { type Kysely, sql } from "kysely"

/**
 * Adds a layout to each Section: `list` (one column, as before), `grid` (two
 * columns) or `carousel` (a row that swipes sideways). It lives on the Heading
 * that starts the Section, so only a Heading may set anything but `list`.
 * Every existing row keeps `list`, so no page changes. See resources/docs/adr/0024.
 * One statement per entry, because PGlite rejects multi-statement queries.
 */
const statements = [
  `ALTER TABLE link_tree_items ADD COLUMN layout text DEFAULT 'list' NOT NULL CONSTRAINT link_tree_items_layout_check CHECK (layout IN ('list', 'grid', 'carousel'))`,
  `ALTER TABLE link_tree_items ADD CONSTRAINT link_tree_items_layout_heading_check CHECK (link_id IS NULL OR layout = 'list')`,
]

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db)
}
