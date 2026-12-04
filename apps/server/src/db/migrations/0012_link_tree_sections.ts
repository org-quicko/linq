import { type Kysely, sql } from "kysely"

/**
 * Adds Sections to Link Trees. A Heading is a `link_tree_items` row with no
 * `link_id`: it sits in the same ordered list as the Items, and the Items after
 * it, up to the next Heading, are its Section. `collapsible` folds a Section
 * behind its Heading on the page, and only a Heading can carry it. Existing
 * rows all keep their Link, so no tree changes. See resources/docs/adr/0023.
 * One statement per entry, because PGlite rejects multi-statement queries.
 */
const statements = [
  `ALTER TABLE link_tree_items ALTER COLUMN link_id DROP NOT NULL`,
  `ALTER TABLE link_tree_items ADD COLUMN collapsible boolean DEFAULT false NOT NULL`,
  `ALTER TABLE link_tree_items ADD CONSTRAINT link_tree_items_collapsible_heading_check CHECK (link_id IS NULL OR NOT collapsible)`,
]

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db)
}
