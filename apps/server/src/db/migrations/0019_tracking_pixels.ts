import { type Kysely, sql } from "kysely"

/** Adds the type only: PostgreSQL cannot use a new enum value until commit. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TYPE link_type ADD VALUE IF NOT EXISTS 'pixel'`.execute(db)
}
