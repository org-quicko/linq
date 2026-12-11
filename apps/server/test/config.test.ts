import { describe, expect, spyOn, test } from "bun:test"
import { loadConfig } from "../src/config.ts"
import { SlugUtil, UrlUtil } from "../src/utils/index.ts"

describe("cache configuration", () => {
  test("defaults the memory sweep interval to 60 seconds", () => {
    expect(loadConfig({ DATABASE_URL: "memory://pglite" }).LINQ_CACHE_SWEEP_INTERVAL).toBe(60)
  })

  test("accepts an independent memory sweep interval", () => {
    const config = loadConfig({
      DATABASE_URL: "memory://pglite",
      LINQ_CACHE_TTL: "300",
      LINQ_CACHE_SWEEP_INTERVAL: "15",
    })

    expect(config.LINQ_CACHE_TTL).toBe(300)
    expect(config.LINQ_CACHE_SWEEP_INTERVAL).toBe(15)
  })
})

describe("database schema configuration", () => {
  test("defaults to the public schema", () => {
    expect(loadConfig({ DATABASE_URL: "memory://pglite" }).LINQ_DB_SCHEMA).toBe("public")
  })

  test("accepts a non-public PostgreSQL schema name", () => {
    expect(
      loadConfig({ DATABASE_URL: "memory://pglite", LINQ_DB_SCHEMA: "shortener_data" })
        .LINQ_DB_SCHEMA,
    ).toBe("shortener_data")
  })
})

describe("security configuration", () => {
  test("keeps outbound metadata fetching opt-in", () => {
    expect(loadConfig({ DATABASE_URL: "memory://pglite" }).LINQ_FETCH_LINK_METADATA).toBe("false")
  })

  test("bounds authenticated request and pending-visit pressure by default", () => {
    const config = loadConfig({ DATABASE_URL: "memory://pglite" })
    expect(config.LINQ_API_RATE_LIMIT_PER_MINUTE).toBe(1_000)
    expect(config.LINQ_VISIT_MAX_PENDING).toBe(1_000)
  })

  test("allows no browser origin on /api/mcp by default", () => {
    expect(loadConfig({ DATABASE_URL: "memory://pglite" }).LINQ_MCP_ALLOWED_ORIGINS).toEqual([])
  })

  test("parses a comma-separated list of MCP origins", () => {
    const config = loadConfig({
      DATABASE_URL: "memory://pglite",
      LINQ_MCP_ALLOWED_ORIGINS: " http://localhost:6274, https://inspector.example.com ",
    })
    expect(config.LINQ_MCP_ALLOWED_ORIGINS).toEqual([
      "http://localhost:6274",
      "https://inspector.example.com",
    ])
  })

  test.each([
    "inspector.example.com",
    "https://inspector.example.com/",
    "https://inspector.example.com/path",
    "ftp://inspector.example.com",
    "null",
  ])("refuses %p as an MCP origin", (origin) => {
    const exit = spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit")
    })
    const error = spyOn(console, "error").mockImplementation(() => {})
    try {
      expect(() =>
        loadConfig({ DATABASE_URL: "memory://pglite", LINQ_MCP_ALLOWED_ORIGINS: origin }),
      ).toThrow("exit")
      expect(error.mock.calls[0]?.[0]).toContain("LINQ_MCP_ALLOWED_ORIGINS")
    } finally {
      exit.mockRestore()
      error.mockRestore()
    }
  })
})

describe("Client UI base path configuration", () => {
  test("defaults to /home", () => {
    expect(loadConfig({ DATABASE_URL: "memory://pglite" }).LINQ_CLIENT_BASE_PATH).toBe("/home")
  })

  test("accepts a multi-segment path and reserves its first segment", () => {
    const config = loadConfig({
      DATABASE_URL: "memory://pglite",
      LINQ_CLIENT_BASE_PATH: "/admin/example",
    })

    expect(config.LINQ_CLIENT_BASE_PATH).toBe("/admin/example")
    expect(SlugUtil.isReservedSlug("ADMIN", config.LINQ_CLIENT_BASE_PATH)).toBe(true)
    expect(SlugUtil.isReservedSlug("campaign", config.LINQ_CLIENT_BASE_PATH)).toBe(false)
  })

  test("accepts a root mount with an app host, and reserves no slug for it", () => {
    const config = loadConfig({
      DATABASE_URL: "memory://pglite",
      LINQ_CLIENT_BASE_PATH: "/",
      LINQ_APP_HOST: "App.Example.com",
    })

    expect(config.LINQ_APP_HOST).toBe("app.example.com")
    expect(UrlUtil.isAppHost(config, "app.example.com:443")).toBe(true)
    expect(UrlUtil.isAppHost(config, "links.example.com")).toBe(false)
    expect(SlugUtil.isReservedSlug("", config.LINQ_CLIENT_BASE_PATH)).toBe(false)
  })
})
