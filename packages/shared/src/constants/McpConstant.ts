/**
 * MCP revisions linq offers, newest first (resources/docs/adr/0023), as the
 * SDK server's `supportedProtocolVersions`. `2026-07-28` is the modern era
 * (no `initialize`; each request carries its revision and capabilities in
 * `_meta`), the other two the legacy era (opened with `initialize`). The list
 * decides `initialize` negotiation and which `MCP-Protocol-Version` a legacy
 * request may name; the modern revisions served are the SDK's own.
 */
export const MCP_PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18"] as const
