import { afterEach, beforeAll, describe, expect, test } from "bun:test"
import {
  type Claim,
  claimsForPreset,
  MCP_LATEST_LEGACY_PROTOCOL_VERSION,
  MCP_META,
  type McpToolDescriptor,
  PermissionUtil,
} from "@linq/shared"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { MemoryCacheAdapter } from "../src/adapters/index.ts"
import { McpToolCatalog, McpToolRunner } from "../src/mcp/index.ts"
import { ApiKeyService, McpService } from "../src/services/index.ts"
import { createHarness, type Harness, type TestResponse } from "./helpers/app.ts"
import { testConfig } from "./helpers/db.ts"

/** The legacy-era revision every `rpc` POST names, after `initialize`. */
const VERSION = MCP_LATEST_LEGACY_PROTOCOL_VERSION

type RpcOptions = { version?: string | null; origin?: string; method?: string }

/** One POST to /api/mcp. `version: null` leaves the MCP-Protocol-Version header off. */
function rpc(
  h: Harness,
  key: string | undefined,
  message: unknown,
  { version = VERSION, origin, method = "POST" }: RpcOptions = {},
): Promise<TestResponse> {
  const headers: Record<string, string> = { accept: "application/json, text/event-stream" }
  if (version !== null) headers["mcp-protocol-version"] = version
  if (origin) headers.origin = origin
  return h.request("/api/mcp", {
    key,
    method,
    headers,
    body:
      method === "POST"
        ? typeof message === "string"
          ? message
          : JSON.stringify(message)
        : undefined,
  })
}

/** `tools/call`, returning the JSON-RPC body. */
async function call(
  h: Harness,
  key: string,
  name: string,
  args: unknown = {},
  id: number | string = 1,
) {
  const res = await rpc(h, key, {
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name, arguments: args },
  })
  expect(res.status).toBe(200)
  return res.json()
}

async function toolNames(h: Harness, key: string): Promise<string[]> {
  const res = await rpc(h, key, { jsonrpc: "2.0", id: 1, method: "tools/list" })
  return (await res.json()).result.tools.map((tool: McpToolDescriptor) => tool.name)
}

async function keyWith(h: Harness, claims: Claim[]) {
  const { row, secret } = await new ApiKeyService(h.db).create({ name: "custom", claims })
  return { keyId: row.id, key: secret }
}

const linkCount = async (h: Harness) =>
  Number(
    (
      await h.db
        .selectFrom("links")
        .select((eb) => eb.fn.countAll().as("n"))
        .executeTakeFirstOrThrow()
    ).n,
  )

const READ_TOOLS = [
  "whoami",
  "list_domains",
  "get_domain",
  "list_links",
  "get_link",
  "list_link_rules",
  "list_tags",
  "list_qr_codes",
  "get_qr_code",
  "get_analytics_summary",
  "get_analytics_timeseries",
  "get_analytics_breakdown",
  "list_visits",
]
const EDITOR_TOOLS = [
  "create_link",
  "update_link",
  "set_link_rules",
  "create_qr_code",
  "update_qr_code",
  "delete_qr_code",
]
const ADMIN_TOOLS = ["archive_link", "restore_link"]

let h: Harness
let viewer: { keyId: string; key: string }
let editor: { keyId: string; key: string }
let admin: { keyId: string; key: string }
let domain: string

beforeAll(async () => {
  h = await createHarness()
  viewer = await h.actor("viewer")
  editor = await h.actor("editor")
  admin = await h.actor("admin")
  domain = await h.createDomain("mcp.test")
})

describe("transport", () => {
  test("no key, or a bad one, is a 401 with a bearer challenge", async () => {
    for (const key of [undefined, "not-a-key"]) {
      const res = await rpc(h, key, { jsonrpc: "2.0", id: 1, method: "ping" })
      expect(res.status).toBe(401)
      expect(res.headers.get("www-authenticate")).toBe('Bearer realm="linq"')
    }
  })

  test("GET and DELETE are 405, Allow: POST: no stream, no session", async () => {
    for (const method of ["GET", "DELETE"]) {
      const res = await rpc(h, viewer.key, undefined, { method })
      expect(res.status).toBe(405)
      expect(res.headers.get("allow")).toBe("POST")
      expect((await res.json()).error.code).toBe("method_not_allowed")
    }
  })

  test("initialize negotiates a revision, needs no version header, and issues no session", async () => {
    const init = (protocolVersion: string) =>
      rpc(
        h,
        viewer.key,
        {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion, capabilities: {}, clientInfo: { name: "t", version: "1" } },
        },
        { version: null },
      )

    const known = await init("2025-06-18")
    expect(known.status).toBe(200)
    expect(known.headers.get("mcp-session-id")).toBeNull()
    const body = await known.json()
    expect(body.result).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "linq" },
    })
    expect(typeof body.result.instructions).toBe("string")

    expect((await (await init("2099-01-01")).json()).result.protocolVersion).toBe(VERSION)
  })

  test("initialize without clientInfo is -32602", async () => {
    const res = await rpc(h, viewer.key, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: VERSION, capabilities: {} },
    })
    expect((await res.json()).error.code).toBe(-32602)
  })

  test("after initialize, a missing or unsupported version header is a 400", async () => {
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" }
    const missing = await rpc(h, viewer.key, ping, { version: null })
    expect(missing.status).toBe(400)
    expect((await missing.json()).error.code).toBe(-32600)
    // An unknown revision gets the spec's own error, naming what linq speaks, so a
    // modern client can pick one or fall back.
    const old = await rpc(h, viewer.key, ping, { version: "2025-03-26" })
    expect(old.status).toBe(400)
    expect((await old.json()).error).toEqual({
      code: -32022,
      message: "unsupported protocol version: 2025-03-26",
      data: { supported: ["2026-07-28", "2025-11-25", "2025-06-18"], requested: "2025-03-26" },
    })
  })

  test("ping, an id of 0, and an unknown method", async () => {
    const ping = await (await rpc(h, viewer.key, { jsonrpc: "2.0", id: 0, method: "ping" })).json()
    expect(ping).toEqual({ jsonrpc: "2.0", id: 0, result: {} })
    const unknown = await (
      await rpc(h, viewer.key, { jsonrpc: "2.0", id: "x", method: "resources/list" })
    ).json()
    expect(unknown).toMatchObject({ id: "x", error: { code: -32601 } })
  })

  test("a body that is not JSON is -32700, with no id", async () => {
    const res = await rpc(h, viewer.key, "{not json")
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error.code).toBe(-32700)
    expect("id" in body).toBe(false)
  })

  test("invalid envelopes are -32600; a null id is never echoed", async () => {
    for (const message of [
      { jsonrpc: "2.0", id: null, method: "ping" },
      { jsonrpc: "2.0", id: 1.5, method: "ping" },
      { jsonrpc: "1.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", id: 1, method: "ping", params: "x" },
      { jsonrpc: "2.0", id: 1, result: {}, error: { code: 1, message: "x" } },
      { jsonrpc: "2.0", id: 1, error: { code: "x", message: "x" } },
    ]) {
      const res = await rpc(h, viewer.key, message)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.error.code).toBe(-32600)
      expect(body.id).not.toBeNull()
    }
  })

  test("a batch is refused before any of it runs", async () => {
    const before = await linkCount(h)
    const res = await rpc(h, editor.key, [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "create_link",
          arguments: { domain_id: domain, destination: "https://a.example/" },
        },
      },
      { jsonrpc: "2.0", id: 2, method: "ping" },
    ])
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe(-32600)
    expect(await linkCount(h)).toBe(before)
  })

  test("notifications and client responses get an empty 202 and are never acted on", async () => {
    const before = await linkCount(h)
    for (const message of [
      { jsonrpc: "2.0", method: "notifications/initialized" },
      {
        jsonrpc: "2.0",
        method: "tools/call",
        params: {
          name: "create_link",
          arguments: { domain_id: domain, destination: "https://n.example/" },
        },
      },
      { jsonrpc: "2.0", id: 9, result: {} },
      { jsonrpc: "2.0", id: 9, error: { code: -1, message: "no" } },
    ]) {
      const res = await rpc(h, editor.key, message)
      expect(res.status).toBe(202)
      expect(await res.text()).toBe("")
    }
    expect(await linkCount(h)).toBe(before)
  })

  test("a notification or response is still refused for a bad version, or a modern response", async () => {
    const notify = { jsonrpc: "2.0", method: "notifications/initialized" }
    const unsupported = await rpc(h, editor.key, notify, { version: "2025-03-26" })
    expect(unsupported.status).toBe(400)
    expect((await unsupported.json()).error.code).toBe(-32022)

    const modernResponse = await rpc(
      h,
      editor.key,
      { jsonrpc: "2.0", id: 9, result: {} },
      {
        version: "2026-07-28",
      },
    )
    expect(modernResponse.status).toBe(400)
    expect((await modernResponse.json()).error.code).toBe(-32600)

    expect((await rpc(h, editor.key, notify, { version: "2026-07-28" })).status).toBe(202)

    // A response comes after initialize, so, like a request, it must name its revision.
    const headerless = await rpc(
      h,
      editor.key,
      { jsonrpc: "2.0", id: 9, result: {} },
      {
        version: null,
      },
    )
    expect(headerless.status).toBe(400)
    expect((await headerless.json()).error.code).toBe(-32600)
  })

  test("a body over 1 MB is a 413", async () => {
    const res = await rpc(h, viewer.key, {
      jsonrpc: "2.0",
      id: 1,
      method: "ping",
      params: { pad: "x".repeat(1_100_000) },
    })
    expect(res.status).toBe(413)
  })

  test("two concurrent calls with the same id each get their own answer", async () => {
    const [a, b] = await Promise.all([
      call(h, viewer.key, "whoami", {}, 7),
      call(h, editor.key, "whoami", {}, 7),
    ])
    expect(a.result.structuredContent.id).toBe(viewer.keyId)
    expect(b.result.structuredContent.id).toBe(editor.keyId)
  })
})

describe("origin", () => {
  let ho: Harness
  let key: string
  const ALLOWED = "http://localhost:6274"

  beforeAll(async () => {
    ho = await createHarness({ config: { LINQ_MCP_ALLOWED_ORIGINS: [ALLOWED] } })
    key = (await ho.actor("viewer")).key
  })

  const ping = { jsonrpc: "2.0", id: 1, method: "ping" }

  test("an unlisted origin is a 403, with or without a key, on every method", async () => {
    for (const origin of ["https://evil.example", "null"]) {
      expect((await rpc(ho, key, ping, { origin })).status).toBe(403)
      expect((await rpc(ho, undefined, ping, { origin })).status).toBe(403)
      expect((await rpc(ho, key, undefined, { origin, method: "GET" })).status).toBe(403)
      const preflight = await ho.request("/api/mcp", {
        method: "OPTIONS",
        headers: { origin, "access-control-request-method": "POST" },
      })
      expect(preflight.status).toBe(403)
    }
  })

  test("a listed origin passes, preflight included", async () => {
    const preflight = await ho.request("/api/mcp", {
      method: "OPTIONS",
      headers: {
        origin: ALLOWED,
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization, content-type, mcp-protocol-version",
      },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get("access-control-allow-headers")).toContain("mcp-protocol-version")
    expect((await rpc(ho, key, ping, { origin: ALLOWED })).status).toBe(200)

    // A browser can read why it was refused and when to retry.
    const refused = await rpc(ho, undefined, ping, { origin: ALLOWED })
    expect(refused.status).toBe(401)
    const exposed = refused.headers.get("access-control-expose-headers")?.toLowerCase() ?? ""
    expect(exposed).toContain("www-authenticate")
    expect(exposed).toContain("retry-after")
  })

  test("no Origin header (a native client) passes", async () => {
    expect((await rpc(ho, key, ping)).status).toBe(200)
  })

  test("the REST API's CORS is unchanged", async () => {
    const res = await ho.request("/api/v1/me", { key, headers: { origin: "https://evil.example" } })
    expect(res.status).toBe(200)
  })
})

describe("tools/list", () => {
  test("every input schema is a closed object", async () => {
    const res = await rpc(h, admin.key, { jsonrpc: "2.0", id: 1, method: "tools/list" })
    const tools: McpToolDescriptor[] = (await res.json()).result.tools
    expect(new Set(tools.map((tool) => tool.name)).size).toBe(tools.length)
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe("object")
      expect(tool.inputSchema.additionalProperties).toBe(false)
      expect(tool.inputSchema.$schema).toBeUndefined()
      expect(tool.annotations.title).toBe(tool.title)
    }
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool.inputSchema]))
    expect(byName.get_link?.required).toEqual(["id"])
    expect(byName.set_link_rules?.required).toEqual(["id", "rules"])
    expect(Object.keys(byName.update_link?.properties as object)).not.toContain("status")
    expect(Object.keys(byName.update_link?.properties as object)).not.toContain("slug")
    expect(byName.list_links?.properties).toMatchObject({ tags: { type: "array" } })
    expect(byName.get_analytics_breakdown?.required).toEqual(["dimension"])
  })

  test("follows the key's claims, preset by preset", async () => {
    expect((await toolNames(h, viewer.key)).sort()).toEqual([...READ_TOOLS].sort())
    expect((await toolNames(h, editor.key)).sort()).toEqual([...READ_TOOLS, ...EDITOR_TOOLS].sort())
    expect((await toolNames(h, admin.key)).sort()).toEqual(
      [...READ_TOOLS, ...EDITOR_TOOLS, ...ADMIN_TOOLS].sort(),
    )
  })

  test("only additive writes claim to be non-destructive", async () => {
    const res = await rpc(h, admin.key, { jsonrpc: "2.0", id: 1, method: "tools/list" })
    const hints = Object.fromEntries(
      (await res.json()).result.tools.map((tool: McpToolDescriptor) => [
        tool.name,
        tool.annotations.destructiveHint,
      ]),
    )
    for (const name of [
      "update_link",
      "set_link_rules",
      "archive_link",
      "update_qr_code",
      "delete_qr_code",
    ])
      expect(hints[name]).toBe(true)
    for (const name of ["create_link", "restore_link", "create_qr_code"])
      expect(hints[name]).toBe(false)
  })

  test("never offers purge, key management or domain writes", async () => {
    const names = await toolNames(h, admin.key)
    for (const name of names)
      expect(name).not.toMatch(/purge|key|create_domain|update_domain|archive_domain/)
  })

  test("isolated claims: each tool appears for exactly the claim its route checks", async () => {
    const only = async (claims: Claim[]) =>
      (await toolNames(h, (await keyWith(h, claims)).key)).sort()
    expect(await only([])).toEqual(["whoami"])
    expect(await only([{ action: "read", subject: "Analytics" }])).toEqual(
      [
        "get_analytics_breakdown",
        "get_analytics_summary",
        "get_analytics_timeseries",
        "whoami",
      ].sort(),
    )
    expect(await only([{ action: "archive", subject: "Link" }])).toEqual(
      ["archive_link", "restore_link", "whoami"].sort(),
    )
    expect(await only([{ action: "restore", subject: "Link" }])).toEqual(["whoami"])
    expect(await only([{ action: "read", subject: "Rule" }])).toEqual(["whoami"])
    expect(await only([{ action: "create", subject: "QrCode" }])).toEqual(["whoami"])
    expect(await only([{ action: "update", subject: "Link" }])).toEqual(
      [
        "create_qr_code",
        "delete_qr_code",
        "set_link_rules",
        "update_link",
        "update_qr_code",
        "whoami",
      ].sort(),
    )
  })

  test("a tool the key may not use is refused without reaching its route", async () => {
    const link = await h.createLink(editor.key, domain)
    const body = await call(h, editor.key, "archive_link", { id: link.id })
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('lacks the "archive Link" claim')
    const reread = await (await h.request(`/api/v1/links/${link.id}`, { key: editor.key })).json()
    expect(reread.status).toBe("active")
  })

  test("an unknown tool or a malformed call is -32602", async () => {
    expect((await call(h, viewer.key, "purge_link", {})).error.code).toBe(-32602)
    const malformed = await rpc(h, viewer.key, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "whoami", arguments: [1] },
    })
    expect((await malformed.json()).error.code).toBe(-32602)
  })
})

describe("tools/call", () => {
  test("whoami is the calling key, without its secret", async () => {
    const { result } = await call(h, editor.key, "whoami")
    expect(result.structuredContent).toMatchObject({ id: editor.keyId, preset: "editor" })
    for (const field of Object.keys(result.structuredContent)) {
      expect(field).not.toMatch(/secret|hash/)
    }
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent)
  })

  test("create_link answers exactly what GET /links/:id does", async () => {
    const { result } = await call(h, editor.key, "create_link", {
      domain_id: domain,
      destination: "https://example.com/mcp",
      slug: "/via-mcp/",
      tags: ["MCP"],
    })
    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({ slug: "via-mcp", tags: ["mcp"] })
    const rest = await (
      await h.request(`/api/v1/links/${result.structuredContent.id}`, { key: editor.key })
    ).json()
    expect(result.structuredContent).toEqual(rest)
  })

  test("list_links filters by a tag array and by domain ids, and pages", async () => {
    const other = await h.createDomain("mcp-other.test")
    await h.createLink(editor.key, domain, { tags: ["only-a"] })
    await h.createLink(editor.key, other, { tags: ["only-b"] })

    const byTag = (await call(h, viewer.key, "list_links", { tags: ["only-a"] })).result
      .structuredContent
    expect(byTag.total).toBe(1)
    expect(byTag.data[0].tags).toEqual(["only-a"])

    const byDomain = (await call(h, viewer.key, "list_links", { domain_ids: [other] })).result
      .structuredContent
    expect(byDomain.data.map((link: { domain_id: string }) => link.domain_id)).toEqual([other])

    const page = (await call(h, viewer.key, "list_links", { limit: 1, offset: 1 })).result
      .structuredContent
    expect(page).toMatchObject({ limit: 1, offset: 1 })
    expect(page.data).toHaveLength(1)
  })

  test("arguments that do not fit the schema are an isError result, and reach no route", async () => {
    const link = await h.createLink(editor.key, domain)
    for (const [name, args] of [
      ["update_link", { id: link.id, status: "archived" }],
      ["update_link", { id: link.id, slug: "renamed" }],
      ["get_link", { id: 42 }],
      ["list_links", { tags: ["a,b"] }],
      ["list_visits", { link_id: [link.id] }],
    ] as const) {
      const { result } = await call(h, admin.key, name, args)
      expect(result.isError).toBe(true)
      expect(result.content[0].text).toStartWith("validation_failed (400)")
    }
    const reread = await (await h.request(`/api/v1/links/${link.id}`, { key: admin.key })).json()
    expect(reread).toMatchObject({ status: "active", slug: link.slug })
  })

  test("invalid arguments are a protocol error on 2025-06-18, a tool result from 2025-11-25", async () => {
    const message = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_link", arguments: {} },
    }
    const june = await (await rpc(h, viewer.key, message, { version: "2025-06-18" })).json()
    expect(june.error.code).toBe(-32602)
    expect(june.result).toBeUndefined()

    const november = await (await rpc(h, viewer.key, message, { version: "2025-11-25" })).json()
    expect(november.result.isError).toBe(true)
  })

  test("a path id must be a UUID, so no tool can reach another route", async () => {
    const archived = await h.createLink(editor.key, domain)
    await h.request(`/api/v1/links/${archived.id}`, { key: admin.key, method: "DELETE" })
    for (const id of ["purge", "count", "../keys", `${archived.id}/purge`]) {
      const { result } = await call(h, admin.key, "archive_link", { id })
      expect(result.isError).toBe(true)
      expect(result.content[0].text).toStartWith("validation_failed (400)")
    }
    const still = await h.request(`/api/v1/links/${archived.id}`, { key: admin.key })
    expect(still.status).toBe(200)
  })

  test("a route's refusal is its own envelope: not found, invalid window", async () => {
    const missing = await call(h, viewer.key, "get_link", {
      id: "00000000-0000-7000-8000-000000000000",
    })
    expect(missing.result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: "not_found" } },
    })
    expect(missing.result.content[0].text).toBe("not_found (404): link not found")

    const window = await call(h, viewer.key, "get_analytics_summary", {
      from: "2026-03-01",
      to: "2026-01-01",
    })
    expect(window.result.isError).toBe(true)
    expect(window.result.content[0].text).toStartWith(
      "validation_failed (400): request validation failed",
    )
    expect(window.result.structuredContent.error.details[0].message).toBe(
      "from must be on or before to",
    )
  })

  test("archive_link then restore_link round-trips", async () => {
    const link = await h.createLink(editor.key, domain)
    expect(
      (await call(h, admin.key, "archive_link", { id: link.id })).result.structuredContent.status,
    ).toBe("archived")
    expect(
      (await call(h, admin.key, "restore_link", { id: link.id })).result.structuredContent.status,
    ).toBe("active")
  })

  test("set_link_rules replaces the list; list_link_rules wraps it; [] clears it", async () => {
    const link = await h.createLink(editor.key, domain)
    const rules = [
      { destination: "https://example.com/ios", conditions: [{ type: "platform", value: "ios" }] },
    ]
    const set = await call(h, editor.key, "set_link_rules", { id: link.id, rules })
    expect(set.result.structuredContent.data).toHaveLength(1)
    const listed = await call(h, viewer.key, "list_link_rules", { id: link.id })
    expect(listed.result.structuredContent.data[0]).toMatchObject(rules[0] as object)
    const cleared = await call(h, editor.key, "set_link_rules", { id: link.id, rules: [] })
    expect(cleared.result.structuredContent).toEqual({ data: [] })
  })

  test("QR codes: a rename keeps the styling; delete acknowledges with ok", async () => {
    const link = await h.createLink(editor.key, domain)
    const created = (
      await call(h, editor.key, "create_qr_code", {
        link_id: link.id,
        dot_color: "#112233",
        pattern: "rounded",
      })
    ).result.structuredContent
    const renamed = (await call(h, editor.key, "update_qr_code", { id: created.id, name: "Shelf" }))
      .result.structuredContent
    expect(renamed).toMatchObject({ name: "Shelf", dot_color: "#112233", pattern: "rounded" })

    const deleted = await call(h, editor.key, "delete_qr_code", { id: created.id })
    expect(deleted.result).toEqual({
      content: [{ type: "text", text: '{"ok":true}' }],
      structuredContent: { ok: true },
    })
    expect((await call(h, viewer.key, "get_qr_code", { id: created.id })).result.isError).toBe(true)
  })

  test("list_tags and get_analytics_breakdown are bounded", async () => {
    // Tags are counted instance-wide, so this needs a database of its own; the
    // expected winner is fixed here, not read back from the endpoint under test.
    const ht = await createHarness()
    const tagEditor = await ht.actor("editor")
    const tagDomain = await ht.createDomain("bounded.test")
    await ht.createLink(tagEditor.key, tagDomain, { tags: ["bounded-low", "bounded-top"] })
    await ht.createLink(tagEditor.key, tagDomain, { tags: ["bounded-top"] })
    const one = (await call(ht, tagEditor.key, "list_tags", { limit: 1 })).result.structuredContent
    expect(one.data).toEqual([{ tag: "bounded-top", count: 2 }])

    await h.recordVisits(null, domain, { human: 1 }, { referer: "one.test" })
    await h.recordVisits(null, domain, { human: 2 }, { referer: "two.test" })
    const busiest = (
      await call(h, viewer.key, "get_analytics_breakdown", { dimension: "referer", limit: 1 })
    ).result.structuredContent
    expect(busiest.data).toEqual([expect.objectContaining({ key: "two.test" })])
  })

  test("list_visits reads the raw log", async () => {
    const link = await h.createLink(editor.key, domain)
    await h.recordVisits(link.id, domain, { human: 2, bot: 1 })
    const page = (await call(h, viewer.key, "list_visits", { link_id: link.id, bot: "false" }))
      .result.structuredContent
    expect(page.total).toBe(2)
  })
})

describe("dispatch through the REST route", () => {
  let hc: Harness
  let cache: MemoryCacheAdapter

  afterEach(() => cache?.stop())

  test("update_link clears the cached redirect, as the route does", async () => {
    cache = new MemoryCacheAdapter(testConfig)
    hc = await createHarness({ cache })
    const key = (await hc.actor("editor")).key
    const host = "mcp-cache.test"
    const domainId = await hc.createDomain(host)
    const link = await hc.createLink(key, domainId, { slug: "warm" })
    const visit = () =>
      hc.request("/warm", { host, headers: { "user-agent": "Mozilla/5.0 Chrome/120" } })

    expect((await visit()).headers.get("location")).toBe("https://example.com/")
    await call(hc, key, "update_link", { id: link.id, destination: "https://example.org/new" })
    expect((await visit()).headers.get("location")).toBe("https://example.org/new")
  })

  test("a tool call spends the key's REST budget: one unit per message, one more at the route", async () => {
    const hr = await createHarness({ config: { LINQ_API_RATE_LIMIT_PER_MINUTE: 4 } })
    const key = (await hr.actor("viewer")).key

    expect((await hr.request("/api/v1/me", { key })).status).toBe(200) // 1
    expect((await call(hr, key, "whoami")).result.isError).toBeUndefined() // 2, 3

    const inner = await call(hr, key, "whoami") // 4, then the route refuses
    expect(inner.result.isError).toBe(true)
    expect(inner.result.content[0].text).toStartWith("rate_limited (429)")
    expect(inner.result.content[0].text).toMatch(/Retry after \d+ seconds\./)

    const outer = await rpc(hr, key, { jsonrpc: "2.0", id: 1, method: "ping" })
    expect(outer.status).toBe(429)
    expect(outer.headers.get("retry-after")).not.toBeNull()
  })

  test("the route re-authenticates: a key revoked after admission writes nothing", async () => {
    const { keyId, key } = await h.actor("editor")
    const claims = [...claimsForPreset.editor]
    const service = new McpService(
      McpToolCatalog.default(),
      new McpToolRunner(async (request) => {
        await new ApiKeyService(h.db).delete(keyId)
        return h.fetch(request)
      }),
      "test",
    )
    const before = await linkCount(h)
    const reply = await service.handle(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "create_link",
          arguments: { domain_id: domain, destination: "https://r.example/" },
        },
      },
      {
        principal: { keyId, name: "editor", claims, ability: PermissionUtil.defineAbility(claims) },
        authorization: `Bearer ${key}`,
      },
      "legacy",
    )
    expect(reply).toMatchObject({ result: { isError: true } })
    expect(JSON.stringify(reply)).toContain("unauthorized (401)")
    expect(await linkCount(h)).toBe(before)
  })

  test("a failing route or a failing MCP layer leaks nothing", async () => {
    const claims = [...claimsForPreset.viewer]
    const caller = {
      principal: {
        keyId: viewer.keyId,
        name: "viewer",
        claims,
        ability: PermissionUtil.defineAbility(claims),
      },
    }
    const whoami = {
      jsonrpc: "2.0" as const,
      id: 1,
      method: "tools/call",
      params: { name: "whoami" },
    }

    const route500 = new McpService(
      McpToolCatalog.default(),
      new McpToolRunner(
        () =>
          new Response(
            JSON.stringify({ error: { code: "internal", message: "db password is hunter2" } }),
            {
              status: 500,
            },
          ),
      ),
      "test",
    )
    const masked = JSON.stringify(await route500.handle(whoami, caller, "legacy"))
    expect(masked).toContain("internal (500): internal server error")
    expect(masked).not.toContain("hunter2")

    const broken = new McpService(
      McpToolCatalog.default(),
      new McpToolRunner(() => {
        throw new Error("stack detail hunter2")
      }),
      "test",
    )
    const reply = await broken.handle(whoami, caller, "legacy")
    expect(reply).toEqual({
      jsonrpc: "2.0",
      id: 1,
      error: { code: -32603, message: "internal error" },
    })
  })
})

describe("modern era (2026-07-28)", () => {
  const MODERN = "2026-07-28"

  type ModernOptions = {
    /** Merged over the correct headers; `undefined` drops one. */
    headers?: Record<string, string | undefined>
    /** Merged over a well-formed `_meta`; `null` sends none. */
    meta?: Record<string, unknown> | null
  }

  /** A modern request: no initialize, version and capabilities in `_meta`, the routing headers set. */
  function modern(
    key: string,
    method: string,
    params: Record<string, unknown> = {},
    { headers = {}, meta = {} }: ModernOptions = {},
  ) {
    const fullMeta =
      meta === null
        ? undefined
        : {
            [MCP_META.protocolVersion]: MODERN,
            [MCP_META.clientCapabilities]: {},
            [MCP_META.clientInfo]: { name: "test", version: "1" },
            ...meta,
          }
    const all: Record<string, string | undefined> = {
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": MODERN,
      "mcp-method": method,
      ...(method === "tools/call" ? { "mcp-name": String(params.name) } : {}),
      ...headers,
    }
    return h.request("/api/mcp", {
      key,
      method: "POST",
      headers: Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Record<
        string,
        string
      >,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: fullMeta ? { ...params, _meta: fullMeta } : params,
      }),
    })
  }

  test("server/discover answers without a handshake, naming both eras", async () => {
    const res = await modern(viewer.key, "server/discover")
    expect(res.status).toBe(200)
    expect(res.headers.get("mcp-session-id")).toBeNull()
    const { result } = await res.json()
    expect(result).toMatchObject({
      resultType: "complete",
      supportedVersions: ["2026-07-28", "2025-11-25", "2025-06-18"],
      capabilities: { tools: { listChanged: false } },
      cacheScope: "public",
      _meta: { [MCP_META.serverInfo]: { name: "linq" } },
    })
    expect(result.ttlMs).toBeGreaterThan(0)
    expect(result.instructions).toContain("whoami")
  })

  test("tools/list is the key's own list, never to be shared across keys", async () => {
    const { result } = await (await modern(viewer.key, "tools/list")).json()
    expect(result).toMatchObject({ resultType: "complete", cacheScope: "private" })
    expect(result.ttlMs).toBeGreaterThan(0)
    expect(result.tools.map((tool: McpToolDescriptor) => tool.name).sort()).toEqual(
      [...READ_TOOLS].sort(),
    )
  })

  test("tools/call runs through the route and marks the result complete", async () => {
    const { result } = await (
      await modern(editor.key, "tools/call", {
        name: "create_link",
        arguments: { domain_id: domain, destination: "https://example.com/modern" },
      })
    ).json()
    expect(result).toMatchObject({
      resultType: "complete",
      structuredContent: { destination: "https://example.com/modern" },
      _meta: { [MCP_META.serverInfo]: { name: "linq" } },
    })

    const refused = await (
      await modern(viewer.key, "tools/call", {
        name: "create_link",
        arguments: { domain_id: domain, destination: "https://example.com/no" },
      })
    ).json()
    expect(refused.result).toMatchObject({ resultType: "complete", isError: true })
  })

  test("an Mcp-Name that is not plain ASCII may be base64-encoded", async () => {
    const res = await modern(
      viewer.key,
      "tools/call",
      { name: "whoami", arguments: {} },
      { headers: { "mcp-name": `=?base64?${btoa("whoami")}?=` } },
    )
    expect(res.status).toBe(200)
    expect((await res.json()).result.structuredContent.id).toBe(viewer.keyId)
  })

  test("a malformed modern request is refused 400 with the spec's code, before anything runs", async () => {
    const before = await linkCount(h)
    const create = {
      name: "create_link",
      arguments: { domain_id: domain, destination: "https://example.com/refused" },
    }
    const cases: [string, Record<string, unknown>, ModernOptions, number][] = [
      ["tools/list", {}, { meta: { [MCP_META.clientCapabilities]: undefined } }, -32602],
      ["tools/list", {}, { meta: null }, -32602],
      // Header and _meta disagree: malformed, not unsupported.
      ["tools/list", {}, { meta: { [MCP_META.protocolVersion]: "2025-11-25" } }, -32020],
      ["tools/list", {}, { meta: { [MCP_META.protocolVersion]: "2099-01-01" } }, -32020],
      [
        "tools/list",
        {},
        {
          meta: { [MCP_META.protocolVersion]: "2099-01-01" },
          headers: { "mcp-protocol-version": "2099-01-01" },
        },
        -32022,
      ],
      ["tools/list", {}, { headers: { "mcp-protocol-version": "2025-11-25" } }, -32020],
      ["tools/list", {}, { headers: { "mcp-method": undefined } }, -32020],
      ["tools/list", {}, { headers: { "mcp-method": "tools/call" } }, -32020],
      ["tools/call", create, { headers: { "mcp-name": undefined } }, -32020],
      ["tools/call", create, { headers: { "mcp-name": "whoami" } }, -32020],
      // Malformed base64, and base64 of bytes that are not UTF-8.
      ["tools/call", create, { headers: { "mcp-name": "=?base64?Y3Jl*XRlX2xpbms=?=" } }, -32020],
      ["tools/call", create, { headers: { "mcp-name": "=?base64?/w==?=" } }, -32020],
      // A leading byte-order mark is a different name, never stripped into a match.
      [
        "tools/call",
        create,
        {
          headers: {
            "mcp-name": `=?base64?${Buffer.from("\uFEFFcreate_link").toString("base64")}?=`,
          },
        },
        -32020,
      ],
    ]
    for (const [method, params, options, code] of cases) {
      const res = await modern(editor.key, method, params, options)
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body).toMatchObject({ id: 1, error: { code } })
      if (code === -32022)
        expect(body.error.data.supported).toEqual(["2026-07-28", "2025-11-25", "2025-06-18"])
    }
    expect(await linkCount(h)).toBe(before)
  })

  test("a legacy revision named in _meta is served the legacy way, so -32022's list holds", async () => {
    const res = await modern(
      viewer.key,
      "tools/list",
      {},
      {
        meta: { [MCP_META.protocolVersion]: "2025-11-25" },
        headers: { "mcp-protocol-version": "2025-11-25" },
      },
    )
    expect(res.status).toBe(200)
    const { result } = await res.json()
    expect(result.tools.length).toBeGreaterThan(0)
    expect(result.resultType).toBeUndefined()
  })

  test("legacy methods are gone, and errors carry an HTTP status", async () => {
    const ping = await modern(viewer.key, "ping")
    expect(ping.status).toBe(404)
    expect((await ping.json()).error.code).toBe(-32601)

    const unknown = await modern(viewer.key, "tools/call", { name: "purge_link", arguments: {} })
    expect(unknown.status).toBe(400)
    expect((await unknown.json()).error.code).toBe(-32602)
  })

  test("both eras are served side by side on one endpoint and one key", async () => {
    const legacyInit = await rpc(
      h,
      viewer.key,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: VERSION,
          capabilities: {},
          clientInfo: { name: "t", version: "1" },
        },
      },
      { version: null },
    )
    const legacy = (await legacyInit.json()).result
    expect(legacy.protocolVersion).toBe(VERSION)
    expect(legacy.resultType).toBeUndefined()

    const legacyList = await (
      await rpc(h, viewer.key, { jsonrpc: "2.0", id: 2, method: "tools/list" })
    ).json()
    expect(legacyList.result.resultType).toBeUndefined()
    expect(legacyList.result.cacheScope).toBeUndefined()

    expect((await (await modern(viewer.key, "tools/list")).json()).result.resultType).toBe(
      "complete",
    )
  })
})

describe("interop with the official MCP SDK client", () => {
  test("initialize, list tools and call one", async () => {
    const transport = new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
      fetch: (url, init) => h.fetch(new Request(String(url), init)),
      requestInit: { headers: { authorization: `Bearer ${editor.key}` } },
    })
    const client = new Client({ name: "linq-test", version: "1.0.0" })
    await client.connect(transport)
    try {
      expect(client.getServerVersion()?.name).toBe("linq")
      expect(client.getInstructions()).toContain("whoami")

      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name)).toContain("create_link")

      const result = await client.callTool({
        name: "create_link",
        arguments: { domain_id: domain, destination: "https://example.com/sdk" },
      })
      expect(result.isError).toBeFalsy()
      expect(result.structuredContent).toMatchObject({ destination: "https://example.com/sdk" })
    } finally {
      await client.close()
    }
  })
})
