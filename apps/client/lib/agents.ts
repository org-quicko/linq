/**
 * The setup an AI agent's MCP client needs to reach one linq server: its
 * `/api/mcp` endpoint, a name to list it under, and the key it acts with.
 * Built on the fly from the saved server, never stored, so nothing here is a
 * second copy of a key. See resources/docs/adr/0023.
 */
export type AgentConnection = {
  /** What the client lists the server as, e.g. `linq`. */
  name: string
  /** `https://links.example.com/api/mcp`. */
  endpoint: string
  /** The API key the agent acts with, or a masked stand-in for display. */
  key: string
}

/** The shell a Claude Code command is pasted into. */
export type Shell = "posix" | "powershell"

export const DEFAULT_AGENT_NAME = "linq"

/**
 * A name every client accepts unquoted: a Codex TOML table key, a Claude Code
 * argument, a JSON property.
 */
export function isAgentName(name: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)
}

/** A saved server's MCP endpoint. `apiUrl` is an origin with no trailing slash. */
export function mcpEndpoint(apiUrl: string): string {
  return `${apiUrl.replace(/\/+$/, "")}/api/mcp`
}

/** Whether the endpoint is on this machine, where only a local process can reach it. */
export function isLocalEndpoint(endpoint: string): boolean {
  try {
    const host = new URL(endpoint).hostname
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]"
  } catch {
    return false
  }
}

/** Enough of a key to recognise it (`linq_wmU9…`), never enough to use it. */
export function maskKey(key: string): string {
  return key.length > 9 ? `${key.slice(0, 9)}…` : "…"
}

/**
 * A Claude Code command that adds the server at user scope. It removes a
 * server of the same name first, since `claude mcp add` refuses an existing
 * name, so running it again switches that name to this server and key.
 */
export function claudeCodeCommand(c: AgentConnection, shell: Shell): string {
  const quote = shell === "powershell" ? powerShellQuote : posixQuote
  const silence = shell === "powershell" ? "2>$null" : "2>/dev/null"
  return [
    `claude mcp remove --scope user ${c.name} ${silence}`,
    `claude mcp add --transport http --scope user ${c.name} ${quote(c.endpoint)} --header ${quote(`Authorization: Bearer ${c.key}`)}`,
  ].join("; ")
}

/** The table to merge into `~/.codex/config.toml`. */
export function codexToml(c: AgentConnection): string {
  return [
    `[mcp_servers.${c.name}]`,
    `url = ${JSON.stringify(c.endpoint)}`,
    `http_headers = { Authorization = ${JSON.stringify(`Bearer ${c.key}`)} }`,
  ].join("\n")
}

/** The entry to merge into Cursor's `mcp.json`. */
export function cursorJson(c: AgentConnection): string {
  return json({ mcpServers: { [c.name]: cursorServer(c) } })
}

/** Cursor's one-click install link, carrying the same entry. */
export function cursorInstallUrl(c: AgentConnection): string {
  const config = base64(JSON.stringify(cursorServer(c)))
  return `cursor://anysphere.cursor-deeplink/mcp/install?${new URLSearchParams({ name: c.name, config })}`
}

/**
 * Claude Desktop, through the `mcp-remote` bridge: a local process, so it
 * reaches a server on this machine too, which a remote connector cannot. The
 * key rides in an environment variable, as `mcp-remote` recommends, so no
 * space inside an argument trips Windows' quoting.
 */
export function claudeDesktopJson(c: AgentConnection): string {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a literal placeholder mcp-remote fills from `env`
  const header = "Authorization:${LINQ_AUTH_HEADER}"
  const args = ["-y", "mcp-remote", c.endpoint, "--header", header]
  if (c.endpoint.startsWith("http://")) args.push("--allow-http")
  return json({
    mcpServers: {
      [c.name]: { command: "npx", args, env: { LINQ_AUTH_HEADER: `Bearer ${c.key}` } },
    },
  })
}

/** The common `mcpServers` shape most other clients and the MCP Inspector's `--config` read. */
export function mcpServersJson(c: AgentConnection): string {
  return json({
    mcpServers: {
      [c.name]: { type: "http", url: c.endpoint, headers: { Authorization: `Bearer ${c.key}` } },
    },
  })
}

/** A first request that exercises reading, whatever the key may do. */
export const TRY_PROMPT =
  "Using linq: who am I, which domains can I create short links on, and which are my five most visited links?"

function cursorServer(c: AgentConnection) {
  return { url: c.endpoint, headers: { Authorization: `Bearer ${c.key}` } }
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

/** One single-quoted POSIX word; an embedded `'` closes, escapes and reopens. */
function posixQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`
}

/** One single-quoted PowerShell string; an embedded `'` is doubled. */
function powerShellQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/** Base64 of UTF-8, which `btoa` alone cannot take. */
function base64(value: string): string {
  let binary = ""
  for (const byte of new TextEncoder().encode(value)) binary += String.fromCharCode(byte)
  return btoa(binary)
}
