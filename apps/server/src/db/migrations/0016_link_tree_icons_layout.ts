import { type Kysely, sql } from "kysely"

/**
 * Adds a fifth Section layout, `icons`: a row of round icons, drawn under the
 * profile picture when the Section is at the top level, as social links are on
 * other link-in-bio pages. No existing row changes. See resources/docs/adr/0024.
 * One statement per entry, because PGlite rejects multi-statement queries.
 */
const statements = [
  `ALTER TABLE link_tree_items DROP CONSTRAINT link_tree_items_layout_check`,
  `ALTER TABLE link_tree_items ADD CONSTRAINT link_tree_items_layout_check CHECK (layout IN ('list', 'grid', 'carousel', 'folder', 'icons'))`,
]

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db)
}
