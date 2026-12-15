import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test"
import type { Action, Claim, Link, LinkType, Subject } from "@linq/shared"
import type { Kysely } from "kysely"
import { MemoryCacheAdapter } from "../src/adapters/index.ts"
import { up as migrateClaims } from "../src/db/migrations/0020_resource_claims.ts"
import { ApiKeyService } from "../src/services/index.ts"
import { createHarness, type Harness } from "./helpers/app.ts"
import { testConfig } from "./helpers/db.ts"

const HOST = "pixels.test"
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120"
let h: Harness
let admin: string
let domain: string
const cache = new MemoryCacheAdapter(testConfig)

beforeAll(async () => {
  h = await createHarness({ cache })
  admin = (await h.actor("admin")).key
  domain = await h.createDomain(HOST, "https://example.com/missing")
})
afterAll(async () => {
  setSystemTime()
  cache.stop()
  await h.flushVisits()
  await h.db.destroy()
})

async function keyWith(claims: Claim[]) {
  return (await new ApiKeyService(h.db).create({ name: "scoped", claims, expiresAt: null })).secret
}
async function pixel(body: Record<string, unknown> = {}): Promise<Link> {
  const res = await h.post("/api/v1/pixels", admin, {
    domain_id: domain,
    name: "Newsletter",
    ...body,
  })
  expect(res.status).toBe(201)
  return res.json()
}
const get = (path: string, method = "GET", userAgent = UA) =>
  h.request(path, { host: HOST, method, headers: { "user-agent": userAgent } })

describe("pixel delivery", () => {
  test("returns a transparent GIF without auth and records each GET, including query and UTM data", async () => {
    const p = await pixel({ slug: "newsletter" })
    const res = await get("/newsletter?utm_source=email&tag=a&tag=b")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("image/gif")
    expect(res.headers.get("cache-control")).toBe("no-cache, no-store, must-revalidate")
    expect(res.headers.get("pragma")).toBe("no-cache")
    expect(res.headers.get("expires")).toBe("0")
    expect(res.headers.has("set-cookie")).toBe(false)
    expect(res.headers.has("location")).toBe(false)
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(new TextDecoder().decode(bytes.slice(0, 6))).toBe("GIF89a")
    expect([...bytes.slice(6, 10)]).toEqual([1, 0, 1, 0])
    expect(bytes[22] & 1).toBe(1) // Graphic control extension transparency flag.
    expect(Number(res.headers.get("content-length"))).toBe(bytes.length)
    await get("/newsletter")
    await h.flushVisits()
    const visits = await h.db.selectFrom("visits").selectAll().where("link_id", "=", p.id).execute()
    expect(visits).toHaveLength(2)
    expect(visits.every((v) => v.destination === null && v.referer === null && !v.is_bot)).toBe(
      true,
    )
    const tagged = visits.find((v) => v.utm_source === "email")
    expect(tagged?.query_params).toEqual({ utm_source: ["email"], tag: ["a", "b"] })
    const counts = await h.db
      .selectFrom("visit_counts")
      .selectAll()
      .where("link_id", "=", p.id)
      .executeTakeFirstOrThrow()
    expect(Number(counts.human)).toBe(2)
  })

  test("HEAD is bodyless and untracked; preview crawlers receive the GIF and a bot Visit", async () => {
    const p = await pixel()
    const head = await get(`/${p.slug}`, "HEAD")
    expect(head.status).toBe(200)
    expect(await head.text()).toBe("")
    await h.flushVisits()
    expect(
      await h.db.selectFrom("visits").selectAll().where("link_id", "=", p.id).execute(),
    ).toHaveLength(0)
    const bot = await get(`/${p.slug}`, "GET", "Slackbot-LinkExpanding 1.0")
    expect(bot.headers.get("content-type")).toBe("image/gif")
    await h.flushVisits()
    const rows = await h.db.selectFrom("visits").selectAll().where("link_id", "=", p.id).execute()
    expect(rows).toHaveLength(1)
    expect(rows[0].is_bot).toBe(true)
  })

  test("expiry applies to a warm cache; archive and restore invalidate it", async () => {
    const expires = Date.now() + 60_000
    const p = await pixel({ expires_at: new Date(expires).toISOString() })
    expect((await get(`/${p.slug}`)).status).toBe(200)
    setSystemTime(new Date(expires + 1))
    try {
      expect((await get(`/${p.slug}`)).headers.get("location")).toBe("https://example.com/missing")
    } finally {
      setSystemTime()
    }
    expect(
      (await h.request(`/api/v1/links/${p.id}`, { key: admin, method: "DELETE" })).status,
    ).toBe(200)
    expect((await get(`/${p.slug}`)).status).toBe(302)
    expect(
      (await h.patch(`/api/v1/links/${p.id}`, admin, { status: "active", expires_at: null }))
        .status,
    ).toBe(200)
    expect((await get(`/${p.slug}`)).status).toBe(200)
  })

  test("unknown hosts are untracked; configured domain fallbacks still apply", async () => {
    const unknown = await h.request("/anything", { host: "not-ours.test" })
    expect(unknown.status).toBe(404)
    expect((await get("/unknown-pixel")).headers.get("location")).toBe(
      "https://example.com/missing",
    )
  })

  test("rejects redirect settings, immutable address changes, tree Items and QR attachment", async () => {
    const p = await pixel()
    for (const body of [
      { destination: "https://example.com" },
      { rules: [] },
      { forward_query_params: true },
      { preset_params: { a: "b" } },
      { slug: "changed" },
      { domain_id: domain },
      { listed: true },
    ]) {
      expect((await h.patch(`/api/v1/links/${p.id}`, admin, body)).status).toBe(400)
    }
    expect(
      (
        await h.post("/api/v1/link-trees", admin, {
          domain_id: domain,
          name: "Tree",
          items: [{ link_id: p.id }],
        })
      ).status,
    ).toBe(400)
    expect((await h.post("/api/v1/qr-codes", admin, { link_id: p.id })).status).toBe(409)
    expect(
      (
        await h.post("/api/v1/pixels", admin, {
          domain_id: domain,
          name: "Invalid",
          destination: "https://example.com",
        })
      ).status,
    ).toBe(400)
  })

  test("slug reservations span all types until purge, which cascades Visits and rollups", async () => {
    const p = await pixel()
    await get(`/${p.slug}`)
    await h.flushVisits()
    await h.request(`/api/v1/links/${p.id}`, { key: admin, method: "DELETE" })
    expect(
      (
        await h.post("/api/v1/pixels", admin, {
          domain_id: domain,
          slug: p.slug,
          name: "Collision",
        })
      ).status,
    ).toBe(409)
    expect(
      (await h.request(`/api/v1/links/${p.id}/purge`, { key: admin, method: "DELETE" })).status,
    ).toBe(204)
    expect(
      await h.db.selectFrom("visits").selectAll().where("link_id", "=", p.id).execute(),
    ).toHaveLength(0)
    expect(
      await h.db.selectFrom("visit_counts").selectAll().where("link_id", "=", p.id).execute(),
    ).toHaveLength(0)
    expect((await pixel({ slug: p.slug })).slug).toBe(p.slug)
  })
})

describe("independent resource claims", () => {
  for (const type of ["redirect", "tree", "pixel"] as const) {
    const subject: Subject = type === "redirect" ? "Link" : type === "tree" ? "LinkTree" : "Pixel"
    test(`${subject} grants do not grant neighboring subjects, including generic routes`, async () => {
      const claims = (["read", "create", "update", "archive", "restore", "purge"] as Action[]).map(
        (action) => ({ action, subject }),
      )
      const key = await keyWith(claims)
      const resources: Record<LinkType, Link> = {
        redirect: await h.createLink(admin, domain),
        tree: await (
          await h.post("/api/v1/link-trees", admin, { domain_id: domain, name: "Tree" })
        ).json(),
        pixel: await pixel(),
      }
      for (const [kind, resource] of Object.entries(resources)) {
        const allowed = kind === type
        expect((await h.request(`/api/v1/links/${resource.id}`, { key })).status).toBe(
          allowed ? 200 : 403,
        )
        expect(
          (await h.patch(`/api/v1/links/${resource.id}`, key, { name: "Edited" })).status,
        ).toBe(allowed ? 200 : 403)
        expect((await h.request(`/api/v1/links?type=${kind}`, { key })).status).toBe(
          allowed ? 200 : 403,
        )
        expect((await h.request(`/api/v1/links/count?type=${kind}`, { key })).status).toBe(
          allowed ? 200 : 403,
        )
        expect(
          (await h.request(`/api/v1/links/${resource.id}`, { key, method: "DELETE" })).status,
        ).toBe(allowed ? 200 : 403)
        if (allowed) {
          expect(
            (await h.patch(`/api/v1/links/${resource.id}`, key, { status: "active" })).status,
          ).toBe(200)
          await h.request(`/api/v1/links/${resource.id}`, { key, method: "DELETE" })
        } else await h.request(`/api/v1/links/${resource.id}`, { key: admin, method: "DELETE" })
        expect(
          (await h.request(`/api/v1/links/${resource.id}/purge`, { key, method: "DELETE" })).status,
        ).toBe(allowed ? 204 : 403)
      }
      const mixed = await (
        await h.request("/api/v1/links?type=all&status=all&limit=200", { key })
      ).json()
      expect(mixed.data.every((row: Link) => row.type === type)).toBe(true)
      const creation = await h.post("/api/v1/pixels", key, { domain_id: domain, name: "Scoped" })
      expect(creation.status).toBe(type === "pixel" ? 201 : 403)
    })
  }

  test("restore and metadata edits require separate actions, including combined patches", async () => {
    const p = await pixel()
    const key = await keyWith([{ action: "archive", subject: "Pixel" }])
    expect(
      (await h.patch(`/api/v1/links/${p.id}`, key, { status: "archived", name: "Changed" })).status,
    ).toBe(403)
    expect((await h.patch(`/api/v1/links/${p.id}`, key, { status: "archived" })).status).toBe(200)
    expect((await h.patch(`/api/v1/links/${p.id}`, key, { status: "active" })).status).toBe(403)
    expect((await h.patch(`/api/v1/links/${p.id}`, key, {})).status).toBe(403)
    const restore = await keyWith([{ action: "restore", subject: "Pixel" }])
    expect((await h.patch(`/api/v1/links/${p.id}`, restore, { status: "active" })).status).toBe(200)
  })

  test("tree-only creation cannot silently create or select redirect Links", async () => {
    const key = await keyWith([{ action: "create", subject: "LinkTree" }])
    const body = { domain_id: domain, name: "Limited tree" }
    expect((await h.post("/api/v1/link-trees", key, body)).status).toBe(201)
    expect(
      (
        await h.post("/api/v1/link-trees", key, {
          ...body,
          items: [{ url: "https://example.com" }],
        })
      ).status,
    ).toBe(403)
    const link = await h.createLink(admin, domain)
    expect(
      (await h.post("/api/v1/link-trees", key, { ...body, items: [{ link_id: link.id }] })).status,
    ).toBe(403)
  })

  test("analytics, raw Visits, tags, domain counts and bulk purge respect resource visibility", async () => {
    const isolated = await h.createDomain("scope-pixels.test")
    const visible = await pixel({ domain_id: isolated, tags: ["visible"] })
    const hidden = await h.createLink(admin, isolated, { tags: ["hidden"] })
    await h.recordVisits(visible.id, isolated, { human: 2 }, { os: "scope-os" })
    await h.recordVisits(hidden.id, isolated, { human: 7 }, { os: "scope-os" })
    const key = await keyWith([
      { action: "read", subject: "Pixel" },
      { action: "purge", subject: "Pixel" },
      { action: "read", subject: "Analytics" },
      { action: "read", subject: "Visit" },
    ])
    const summary = await (
      await h.request(`/api/v1/analytics/summary?domain_id=${isolated}`, { key })
    ).json()
    expect(summary.human).toBe(2)
    const detail = await (
      await h.request(
        `/api/v1/analytics/summary?domain_id=${isolated}&from=${new Date().toISOString().slice(0, 10)}&os=scope-os`,
        { key },
      )
    ).json()
    expect(detail.human).toBe(2)
    const visits = await (await h.request(`/api/v1/visits?domain_id=${isolated}`, { key })).json()
    expect(visits.total).toBe(2)
    expect(
      (await h.request(`/api/v1/analytics/summary?link_id=${hidden.id}`, { key })).status,
    ).toBe(403)
    expect((await h.request(`/api/v1/visits?link_id=${hidden.id}`, { key })).status).toBe(403)
    const tags = await (await h.request("/api/v1/tags", { key })).json()
    expect(tags.some((row: { tag: string }) => row.tag === "hidden")).toBe(false)
    const domainResponse = await (await h.request(`/api/v1/domains/${isolated}`, { key })).json()
    expect(domainResponse.link_count).toBe(1)
    const noReports = await keyWith([{ action: "read", subject: "Pixel" }])
    expect((await h.request("/api/v1/analytics/summary", { key: noReports })).status).toBe(403)
    expect((await h.request("/api/v1/visits", { key: noReports })).status).toBe(403)
    for (const resource of [visible, hidden])
      await h.request(`/api/v1/links/${resource.id}`, { key: admin, method: "DELETE" })
    expect((await h.request("/api/v1/links/purge", { key, method: "DELETE" })).status).toBe(200)
    expect(
      await h.db.selectFrom("links").select("id").where("id", "=", hidden.id).executeTakeFirst(),
    ).toBeDefined()
    expect(
      await h.db.selectFrom("links").select("id").where("id", "=", visible.id).executeTakeFirst(),
    ).toBeUndefined()
  })

  test("archive conflicts do not reveal hidden tree names or global resource counts", async () => {
    const isolated = await h.createDomain("hidden-conflicts.test")
    const link = await h.createLink(admin, isolated)
    await h.post("/api/v1/link-trees", admin, {
      domain_id: isolated,
      name: "Confidential tree title",
      items: [{ link_id: link.id }],
    })
    const archiveLink = await keyWith([{ action: "archive", subject: "Link" }])
    const linkConflict = await h.request(`/api/v1/links/${link.id}`, {
      key: archiveLink,
      method: "DELETE",
    })
    expect(linkConflict.status).toBe(409)
    expect(await linkConflict.text()).not.toContain("Confidential tree title")
    const archiveDomain = await keyWith([{ action: "archive", subject: "Domain" }])
    const domainConflict = await h.request(`/api/v1/domains/${isolated}`, {
      key: archiveDomain,
      method: "DELETE",
    })
    expect(domainConflict.status).toBe(409)
    expect((await domainConflict.json()).error.message).toBe(
      "domain still has links; purge them first",
    )
  })
  test("claim migration preserves key hashes, duplicates no grants, and copies Link grants to LinkTree and Pixel", async () => {
    const key = await keyWith([
      { action: "read", subject: "Link" },
      { action: "update", subject: "Link" },
      { action: "read", subject: "LinkTree" },
    ])
    const before = await new ApiKeyService(h.db).findByToken(key)
    await migrateClaims(h.db as unknown as Kysely<unknown>)
    await migrateClaims(h.db as unknown as Kysely<unknown>)
    const after = await new ApiKeyService(h.db).findByToken(key)
    expect(after?.id).toBe(before?.id)
    expect(after?.claims).toEqual([
      { action: "read", subject: "Link" },
      { action: "update", subject: "Link" },
      { action: "read", subject: "LinkTree" },
      { action: "read", subject: "Pixel" },
      { action: "update", subject: "LinkTree" },
      { action: "update", subject: "Pixel" },
    ])
  })
})
