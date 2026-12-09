/**
 * The MCP revisions `/api/mcp` speaks, newest first. Both carry the same
 * stateless Streamable HTTP exchange linq implements (`initialize`, `ping`,
 * `tools/list`, `tools/call`; no batches), so either may be negotiated.
 * Earlier revisions differ in ways linq does not implement (HTTP+SSE, batches)
 * and are not offered. See resources/docs/adr/0023.
 */
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18"] as const

/** Answered to an `initialize` asking for a revision linq does not speak. */
export const MCP_LATEST_PROTOCOL_VERSION = MCP_PROTOCOL_VERSIONS[0]

/** JSON-RPC 2.0 error codes MCP rides on. */
export const JSON_RPC_ERROR = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
} as const
