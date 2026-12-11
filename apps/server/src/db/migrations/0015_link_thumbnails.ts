import { type Kysely, sql } from "kysely"

/**
 * Adds `thumbnail_url` to links: the destination's own preview image
 * (`og:image` or `twitter:image`), read by the same metadata fetch as the
 * title and favicon, and shown on the Link's card on a Link Tree. Existing
 * links get null until their destination changes. See resources/docs/adr/0023.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE links ADD COLUMN thumbnail_url text`.execute(db)
}
