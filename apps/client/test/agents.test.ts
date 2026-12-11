import { describe, expect, test } from "bun:test"
import { claimsForPreset } from "@linq/shared"
import {
  type AgentConnection,
  agentAbilities,
  claudeCodeCommand,
  claudeDesktopJson,
  codexToml,
  cursorInstallUrl,
  cursorJson,
  isAgentName,
  isCleartextEndpoint,
  isLocalEndpoint,
  maskKey,
  mcpEndpoint,
  mcpServersJson,
  shownServerStatus,
} from "../lib/agents.ts"

const c: AgentConnection = {
  name: "linq",
  endpoint: "https://links.example.com/api/mcp",
  key: "linq_secret123",
}

describe("the endpoint", () => {
  test("is the saved origin plus /api/mcp", () => {
    expect(mcpEndpoint("https://links.example.com")).toBe("https://links.example.com/api/mcp")
    expect(mcpEndpoint("http://localhost:3000/")).toBe("http://localhost:3000/api/mcp")
  })

  test("knows a loopback host", () => {
    expect(isLocalEndpoint("http://localhost:3000/api/mcp")).toBe(true)
    expect(isLocalEndpoint("http://127.0.0.1:3000/api/mcp")).toBe(true)
    expect(isLocalEndpoint(c.endpoint)).toBe(false)
  })

  test("knows when a key would cross the network in clear text", () => {
    expect(isCleartextEndpoint("http://links.example.com/api/mcp")).toBe(true)
    expect(isCleartextEndpoint("HTTP://links.example.com/api/mcp")).toBe(true)
    expect(isCleartextEndpoint("http://localhost:3000/api/mcp")).toBe(false)
    expect(isCleartextEndpoint(c.endpoint)).toBe(false)
  })
})

test("a name must stand unquoted in every client", () => {
  expect(isAgentName("linq")).toBe(true)
  expect(isAgentName("linq-prod_2")).toBe(true)
  for (const bad of ["", "Linq", "linq prod", "-linq", "linq.prod", "a".repeat(65)])
    expect(isAgentName(bad)).toBe(false)
})

test("a masked key keeps only its recognisable prefix", () => {
  expect(maskKey("linq_wmU98gk3qj663W")).toBe("linq_wmU9…")
  expect(maskKey("short")).toBe("…")
})

describe("Claude Code", () => {
  test("replaces a same-named user-scope server, then adds this one", () => {
    expect(claudeCodeCommand(c, "posix")).toBe(
      "claude mcp remove --scope user linq 2>/dev/null; claude mcp add --transport http --scope user linq 'https://links.example.com/api/mcp' --header 'Authorization: Bearer linq_secret123'",
    )
  })

  test("quotes for each shell", () => {
    const quoted = { ...c, endpoint: "https://x.example/it's/api/mcp" }
    expect(claudeCodeCommand(quoted, "posix")).toContain(`'https://x.example/it'"'"'s/api/mcp'`)
    const ps = claudeCodeCommand(quoted, "powershell")
    expect(ps).toContain("'https://x.example/it''s/api/mcp'")
    expect(ps).toContain("2>$null")
  })

  test("PowerShell's typographic single quotes are escaped too, so none ends the string", () => {
    const curly = { ...c, key: "linq_a\u2019; Remove-Item x \u2018b\u201Ac\u201Bd" }
    const ps = claudeCodeCommand(curly, "powershell")
    expect(ps).toContain(
      "linq_a\u2019\u2019; Remove-Item x \u2018\u2018b\u201A\u201Ac\u201B\u201Bd",
    )
  })
})

test("Codex gets one TOML table", () => {
  expect(codexToml(c)).toBe(
    '[mcp_servers.linq]\nurl = "https://links.example.com/api/mcp"\nhttp_headers = { Authorization = "Bearer linq_secret123" }',
  )
})

describe("Cursor", () => {
  test("the JSON and the install link carry the same entry", () => {
    const entry = JSON.parse(cursorJson(c)).mcpServers.linq
    expect(entry).toEqual({ url: c.endpoint, headers: { Authorization: "Bearer linq_secret123" } })

    const url = new URL(cursorInstallUrl(c))
    expect(url.protocol).toBe("cursor:")
    expect(url.searchParams.get("name")).toBe("linq")
    expect(JSON.parse(atob(url.searchParams.get("config") ?? ""))).toEqual(entry)
  })
})

describe("Claude Desktop", () => {
  test("bridges through mcp-remote with the key in the environment", () => {
    const entry = JSON.parse(claudeDesktopJson(c)).mcpServers.linq
    expect(entry.command).toBe("npx")
    expect(entry.args).toEqual([
      "-y",
      "mcp-remote",
      c.endpoint,
      "--header",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the literal placeholder mcp-remote fills from `env`
      "Authorization:${LINQ_AUTH_HEADER}",
    ])
    expect(entry.env).toEqual({ LINQ_AUTH_HEADER: "Bearer linq_secret123" })
    expect(JSON.stringify(entry.args)).not.toContain("linq_secret123")
  })

  test("allows plain http only to this machine, never a remote host", () => {
    const args = (endpoint: string) =>
      JSON.parse(claudeDesktopJson({ ...c, endpoint })).mcpServers.linq.args
    expect(args("http://localhost:3000/api/mcp")).toContain("--allow-http")
    expect(args("http://links.example.com/api/mcp")).not.toContain("--allow-http")
    expect(args(c.endpoint)).not.toContain("--allow-http")
  })
})

test("the common mcpServers shape is a typed http server", () => {
  expect(JSON.parse(mcpServersJson(c))).toEqual({
    mcpServers: {
      linq: { type: "http", url: c.endpoint, headers: { Authorization: "Bearer linq_secret123" } },
    },
  })
})

describe("what a key lets an agent do", () => {
  test("follows each claim on its own, not a preset's shape", () => {
    expect(agentAbilities([{ action: "read", subject: "Visit" }])).toEqual({
      reads: ["the visit log"],
      createLinks: false,
      editLinks: false,
      archiveLinks: false,
    })
    expect(agentAbilities([{ action: "update", subject: "Link" }])).toEqual({
      reads: [],
      createLinks: false,
      editLinks: true,
      archiveLinks: false,
    })
    expect(agentAbilities([])).toEqual({
      reads: [],
      createLinks: false,
      editLinks: false,
      archiveLinks: false,
    })
  })

  test("matches the presets", () => {
    expect(agentAbilities(claimsForPreset.viewer)).toMatchObject({
      reads: ["links, rules and tags", "domains", "QR codes", "analytics", "the visit log"],
      createLinks: false,
      editLinks: false,
    })
    expect(agentAbilities(claimsForPreset.editor)).toMatchObject({
      createLinks: true,
      editLinks: true,
      archiveLinks: false,
    })
    expect(agentAbilities(claimsForPreset.admin).archiveLinks).toBe(true)
  })
})

describe("the server a setup page shows, after another tab changes the saved servers", () => {
  const shown = { id: "a", apiUrl: "https://a.example", apiKey: "linq_a" }
  const other = { id: "b", apiUrl: "https://b.example", apiKey: "linq_b" }

  test("still active, or only no longer active: the page stays correct for it", () => {
    expect(shownServerStatus(shown, [shown, other], "a")).toBe("current")
    expect(shownServerStatus(shown, [shown, other], "b")).toBe("switched")
    expect(shownServerStatus(shown, [shown], null)).toBe("switched")
  })

  test("removed, or given a new address or key: the page must stop offering it", () => {
    expect(shownServerStatus(shown, [other], "b")).toBe("gone")
    expect(shownServerStatus(shown, [{ ...shown, apiKey: "linq_new" }], "a")).toBe("gone")
    expect(shownServerStatus(shown, [{ ...shown, apiUrl: "https://moved.example" }], "a")).toBe(
      "gone",
    )
  })
})
