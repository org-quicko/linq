import { afterAll, beforeAll, expect, test } from "bun:test"

/**
 * `api()` normally calls whichever server is active. A caller bound to one
 * server (Settings → AI agents minting a key for that server's setup) passes it
 * explicitly, and must reach that server even after another tab switches.
 */
class MemoryStorage {
  private map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
}

const calls: { url: string; authorization: string | null }[] = []
const realFetch = globalThis.fetch
const g = globalThis as unknown as { window?: unknown }

beforeAll(() => {
  g.window = { localStorage: new MemoryStorage(), location: { pathname: "/links/", href: "" } }
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      authorization: new Headers(init?.headers).get("authorization"),
    })
    // A server whose key is revoked answers 401.
    const status = String(input).startsWith("https://revoked.example") ? 401 : 200
    return new Response(JSON.stringify({ ok: true }), {
      status,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
})

afterAll(() => {
  delete g.window
  globalThis.fetch = realFetch
})

test("a bound call reaches its own server, not the active one", async () => {
  const { addServer, setActiveServer } = await import("../lib/servers.ts")
  const { api } = await import("../lib/api.ts")

  const staging = addServer({
    name: "staging",
    apiUrl: "https://staging.example",
    apiKey: "linq_s",
  })
  addServer({ name: "prod", apiUrl: "https://prod.example", apiKey: "linq_p" })
  // Another tab made production active after the page bound itself to staging.
  setActiveServer(addServer({ name: "prod2", apiUrl: "https://prod.example", apiKey: "linq_p" }).id)

  await api("/v1/keys", { method: "POST", body: "{}", server: staging })
  await api("/v1/me")

  expect(calls).toEqual([
    { url: "https://staging.example/api/v1/keys", authorization: "Bearer linq_s" },
    { url: "https://prod.example/api/v1/me", authorization: "Bearer linq_p" },
  ])
})

test("a 401 on a bound call leaves the active connection alone; on the active one, drops it", async () => {
  const { activeServer, addServer, setActiveServer } = await import("../lib/servers.ts")
  const { api, ApiError } = await import("../lib/api.ts")
  const location = (globalThis as unknown as { window: { location: { href: string } } }).window
    .location

  const revoked = addServer({ name: "old", apiUrl: "https://revoked.example", apiKey: "linq_r" })
  const prod = addServer({ name: "prod", apiUrl: "https://prod.example", apiKey: "linq_p" })
  setActiveServer(prod.id)
  location.href = ""

  await expect(api("/v1/keys", { method: "POST", server: revoked })).rejects.toBeInstanceOf(
    ApiError,
  )
  expect(activeServer()?.id).toBe(prod.id)
  expect(location.href).toBe("")

  setActiveServer(revoked.id)
  await expect(api("/v1/me")).rejects.toBeInstanceOf(ApiError)
  expect(activeServer()).toBeNull()
  expect(location.href).toContain("reason=unauthorized")
})
