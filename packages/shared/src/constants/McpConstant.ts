/**
 * MCP revisions linq speaks, by era (resources/docs/adr/0023). The modern era
 * (2026-07-28 on) is stateless: no `initialize`, each request carries its
 * revision and capabilities in `_meta`. The legacy era (2025-11-25 and before)
 * opens with `initialize`. linq is dual-era: an `initialize` request, or one
 * without modern `_meta`, is served the legacy way. Both run over the same
 * stateless Streamable HTTP endpoint; earlier legacy revisions differ in ways
 * linq does not implement (HTTP+SSE, batches) and are not offered.
 */
export const MCP_MODERN_PROTOCOL_VERSIONS = ["2026-07-28"] as const

export const MCP_LEGACY_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18"] as const

/** Every revision linq speaks, newest first: what `server/discover` and a version error list. */
export const MCP_PROTOCOL_VERSIONS = [
  ...MCP_MODERN_PROTOCOL_VERSIONS,
  ...MCP_LEGACY_PROTOCOL_VERSIONS,
] as const

/** Answered to an `initialize` asking for a revision linq does not speak. */
export const MCP_LATEST_LEGACY_PROTOCOL_VERSION = MCP_LEGACY_PROTOCOL_VERSIONS[0]

/** The modern era's per-request and per-result `_meta` keys. */
export const MCP_META = {
  protocolVersion: "io.modelcontextprotocol/protocolVersion",
  clientCapabilities: "io.modelcontextprotocol/clientCapabilities",
  clientInfo: "io.modelcontextprotocol/clientInfo",
  serverInfo: "io.modelcontextprotocol/serverInfo",
} as const

/** JSON-RPC 2.0 error codes MCP rides on, and the ones the modern era adds. */
export const JSON_RPC_ERROR = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  /** A required header is missing, or disagrees with the body. */
  headerMismatch: -32020,
  /** The request needs a client capability `_meta` did not declare. */
  missingRequiredClientCapability: -32021,
  /** `data: { supported, requested }`. */
  unsupportedProtocolVersion: -32022,
} as const
