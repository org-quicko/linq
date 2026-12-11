import { type Kysely, sql } from "kysely"

/**
 * Gives Items a depth of their own, so Links and Sections interleave at any
 * level: an Item at depth d+1 sits in the Section whose Heading is at depth d
 * above it, and one at depth 0 at the top level, even after a Folder. Until
 * now an Item belonged to the Heading just above it and was stored at depth 0;
 * the backfill gives each one that Heading's depth plus one (0 with no Heading
 * above it), so no page changes. See resources/docs/adr/0024.
 * One statement per entry, because PGlite rejects multi-statement queries.
 */
const statements = [
  `ALTER TABLE link_tree_items DROP CONSTRAINT link_tree_items_depth_heading_check`,
  `UPDATE link_tree_items AS item SET depth = COALESCE((SELECT heading.depth + 1 FROM link_tree_items AS heading WHERE heading.tree_id = item.tree_id AND heading.link_id IS NULL AND heading.position < item.position ORDER BY heading.position DESC LIMIT 1), 0) WHERE item.link_id IS NOT NULL`,
]

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db)
}
