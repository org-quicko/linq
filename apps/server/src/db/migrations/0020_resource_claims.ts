import { type Kysely, sql } from "kysely"

/** Copy each existing Link grant to LinkTree and Pixel, keeping secrets and skipping duplicates.
 * Forward-only: reverting application code requires restoring the pre-upgrade
 * claims backup, since newly edited tree and pixel grants cannot safely be inferred later.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE api_keys SET claims = claims || COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('action', entry.value->>'action', 'subject', subject.name)
        ORDER BY entry.idx, subject.name
      )
      FROM jsonb_array_elements(claims) WITH ORDINALITY AS entry(value, idx)
      CROSS JOIN (VALUES ('LinkTree'), ('Pixel')) AS subject(name)
      WHERE entry.value->>'subject' = 'Link'
        AND entry.value->>'action' IN ('read', 'create', 'update', 'archive', 'restore', 'purge')
        AND NOT claims @> jsonb_build_array(
          jsonb_build_object('action', entry.value->>'action', 'subject', subject.name)
        )
    ), '[]'::jsonb)
  `.execute(db)
}
