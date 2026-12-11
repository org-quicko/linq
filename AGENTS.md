# AGENTS.md

Context for any agent working in this repo. Full user-facing setup and
deployment docs are in `README.md` — read that before touching
`apps/server` or `docker/`. This file only
covers what isn't obvious from the code.

## Running it

- Run heavy operations one at a time: fixture loading, database maintenance,
  client builds, typechecking and test suites. For local verification with
  four million visits, use `resources/docs/scale-verification.md`.

- `bun run dev` / `bun run start` need Postgres reachable at `DATABASE_URL`,
  or the process exits with `ERR_POSTGRES_CONNECTION_REFUSED`. Migrations
  apply automatically at boot; `bun run db:migrate` runs the same runner
  explicitly.
- `bun run test` needs nothing running. It uses an in-memory Postgres
  (PGlite, see `apps/server/test/helpers/db.ts`) per suite, never the real
  database or `DATABASE_URL`.
- Database DDL lives in ordered, frozen Kysely migrations under
  `apps/server/src/db/migrations/` (`0001_initial.ts` is the whole baseline
  schema). Add a new `NNNN_<name>.ts` there, then run `bun run db:codegen`
  against a migrated PostgreSQL database to refresh query types.

## Redis and Caddy are optional, and fail loud

- Redis only activates when `LINQ_REDIS_URL` is set. Once set, Redis must be
  reachable at boot or the server refuses to start — that's intentional
  (`resources/docs/adr/0009`), not a bug to smooth over. A Redis that dies *after* boot
  degrades to Postgres instead.
- Caddy sync only activates when `LINQ_CADDY_ADMIN_URL` is set (needs
  `LINQ_CADDY_UPSTREAM` too). See `resources/docs/adr/0012`.
- Neither is required to run or test linq. Don't make either a hard
  dependency.

## MCP tools mirror REST routes

- `POST /api/mcp` serves AI agents. Each tool in `apps/server/src/mcp/tools/`
  dispatches to one `/api/v1` route with the caller's key
  (`resources/docs/adr/0023`). Never give a tool its own service call or
  permission check. Purge, key management and domain writes are deliberately
  not tools.

## Docs conventions

- `GLOSSARY.md` is glossary only: terms, no implementation detail. See
  "Agent skills" below for its format.

## Where things live

- `README.md` — local setup, Docker, Redis/Caddy, deploying the Client UI.
- `GLOSSARY.md` — domain vocabulary.
- `resources/docs/ARCHITECTURE.md` — how the pieces fit together today.
- `resources/docs/repo-map.md` — where everything lives, in more detail than this list.
- `resources/docs/adr/` — decisions that are hard to reverse, and why.
- `.agents/skills/` — step-by-step procedures for this repo (dev environment,
  DB migrations, ADRs), for any agent.
- `docs` - documentation for linq

## Agent skills

### Domain docs

Single-context. The glossary is `GLOSSARY.md` at the repo root, in the
`domain-modeling` format: a `## Language` section of **bold** terms, each one
or two sentences defining what it *is*, other terms bolded inline, and an
`_Avoid_:` line naming the synonyms not to use. Update it the moment a term is
resolved; never put implementation detail in it.

ADRs live in `resources/docs/adr/`, not `docs/adr/`: `docs/` is the published
Mintlify documentation site. Number them sequentially and write one only when a
decision is hard to reverse, surprising without context, and the result of a
real trade-off (see `linq-adr`). Read the ADRs that touch an area before
changing it, and call out any change that contradicts one.
