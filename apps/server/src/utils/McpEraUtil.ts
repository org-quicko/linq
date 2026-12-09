import {
  JSON_RPC_ERROR,
  type JsonRpcError,
  type JsonRpcRequest,
  MCP_LEGACY_PROTOCOL_VERSIONS,
  MCP_META,
  MCP_MODERN_PROTOCOL_VERSIONS,
  MCP_PROTOCOL_VERSIONS,
  type McpEra,
  type McpRequestHeaders,
} from "@linq/shared"

/**
 * The rules that pick an MCP request's era and admit it to that era, from plain
 * values, so the transport and the tests read the same ones. linq is dual-era
 * (resources/docs/adr/0023): `initialize`, or a request without modern `_meta`,
 * is legacy; a request carrying modern `_meta` or a modern
 * `MCP-Protocol-Version` header is modern, and must then be well formed.
 */
export class McpEraUtil {
  /**
   * The era a request is served in. `initialize` always opens the legacy era;
   * otherwise modern `_meta`, or a modern version header, selects the modern one.
   *
   * @param request - A JSON-RPC request.
   * @param headerVersion - The `MCP-Protocol-Version` header, if sent.
   * @returns The era.
   */
  static eraOf(request: JsonRpcRequest, headerVersion: string | undefined): McpEra {
    if (request.method === "initialize") return "legacy"
    const metaVersion = McpEraUtil.meta(request)?.[MCP_META.protocolVersion]
    // A legacy revision named in `_meta` is served under its own rules, so the
    // revisions a -32022 advertises are all ones a client can actually use.
    if (metaVersion !== undefined) return McpEraUtil.isLegacy(metaVersion) ? "legacy" : "modern"
    return headerVersion !== undefined && McpEraUtil.isModern(headerVersion) ? "modern" : "legacy"
  }

  /**
   * Whether a request may proceed in its era.
   *
   * Legacy: after `initialize`, a supported `MCP-Protocol-Version` header.
   * Modern, in this order: `_meta` carries `protocolVersion` and
   * `clientCapabilities` (else `-32602`); `MCP-Protocol-Version` matches it
   * (else `-32020`); the revision is a modern one linq speaks (else `-32022`);
   * `Mcp-Method` and, on `tools/call`, `Mcp-Name` match the body (else
   * `-32020`). All are HTTP 400.
   *
   * @param request - A JSON-RPC request.
   * @param era - Its era, from `eraOf`.
   * @param headers - The POST's MCP headers.
   * @returns `null` to proceed, or the error to refuse it with.
   */
  static check(
    request: JsonRpcRequest,
    era: McpEra,
    headers: McpRequestHeaders,
  ): JsonRpcError | null {
    return era === "modern"
      ? McpEraUtil.checkModern(request, headers)
      : McpEraUtil.checkLegacy(request, headers)
  }

  /**
   * The HTTP status a modern-era JSON-RPC error is sent with. (A legacy-era
   * reply is always 200: errors live in the body.)
   *
   * @param code - A JSON-RPC error code.
   * @returns The status.
   */
  static httpStatus(code: number): 400 | 404 | 500 {
    if (code === JSON_RPC_ERROR.methodNotFound) return 404
    if (code === JSON_RPC_ERROR.internalError) return 500
    return 400
  }

  /**
   * Whether a notification or a client's response may be accepted (an empty
   * 202). Legacy: a version header, when sent, must be one linq speaks. Modern:
   * a client may POST only requests and notifications, never a response.
   *
   * @param kind - What the message is.
   * @param headerVersion - The `MCP-Protocol-Version` header, if sent.
   * @returns `null` to accept, or the error to refuse it with (HTTP 400).
   */
  static checkUnanswered(
    kind: "notification" | "response",
    headerVersion: string | undefined,
  ): JsonRpcError | null {
    // A response, like a request, comes after initialize, so it carries the
    // revision; linq is stateless and has no negotiated one to assume.
    if (headerVersion === undefined) return kind === "response" ? McpEraUtil.headerRequired() : null
    if (!(MCP_PROTOCOL_VERSIONS as readonly string[]).includes(headerVersion))
      return McpEraUtil.unsupported(headerVersion)
    if (kind === "response" && McpEraUtil.isModern(headerVersion))
      return {
        code: JSON_RPC_ERROR.invalidRequest,
        message: "a client may POST only requests and notifications in this revision",
      }
    return null
  }

  /**
   * An `Mcp-Name` value as sent: plain, or `=?base64?…?=` for one that is not
   * plain ASCII. Strict: anything but well-formed base64 of valid UTF-8 inside
   * the sentinel decodes to `undefined`, so it can never match a name.
   *
   * @param value - The header value.
   * @returns The decoded name, or `undefined` when the encoding is malformed.
   */
  static decodeHeaderValue(value: string): string | undefined {
    const encoded = /^=\?base64\?(.*)\?=$/.exec(value)
    if (!encoded) return value
    const base64 = encoded[1] ?? ""
    if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) return undefined
    try {
      // ignoreBOM keeps a leading U+FEFF, so a name that differs by one never matches.
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        Buffer.from(base64, "base64"),
      )
    } catch {
      return undefined
    }
  }

  private static checkLegacy(
    request: JsonRpcRequest,
    headers: McpRequestHeaders,
  ): JsonRpcError | null {
    if (request.method === "initialize") return null
    // Stateless, linq has no negotiated revision to fall back on, and the one a
    // missing header implies (2025-03-26) is one it does not speak.
    if (headers.protocolVersion === undefined) return McpEraUtil.headerRequired()
    const metaVersion = McpEraUtil.meta(request)?.[MCP_META.protocolVersion]
    if (metaVersion !== undefined && metaVersion !== headers.protocolVersion)
      return McpEraUtil.mismatch("MCP-Protocol-Version", `_meta "${MCP_META.protocolVersion}"`)
    if (!McpEraUtil.isLegacy(headers.protocolVersion))
      return McpEraUtil.unsupported(headers.protocolVersion)
    return null
  }

  private static checkModern(
    request: JsonRpcRequest,
    headers: McpRequestHeaders,
  ): JsonRpcError | null {
    const meta = McpEraUtil.meta(request)
    const version = meta?.[MCP_META.protocolVersion]
    if (typeof version !== "string" || !McpEraUtil.isObject(meta?.[MCP_META.clientCapabilities]))
      return {
        code: JSON_RPC_ERROR.invalidParams,
        message: `a request without initialize must carry _meta "${MCP_META.protocolVersion}" and "${MCP_META.clientCapabilities}"`,
      }
    // Header and body must agree before either is judged: a disagreement is a
    // malformed request, not an unsupported revision.
    if (headers.protocolVersion !== version)
      return McpEraUtil.mismatch("MCP-Protocol-Version", `_meta "${MCP_META.protocolVersion}"`)
    if (!McpEraUtil.isModern(version)) return McpEraUtil.unsupported(version)

    if (headers.method !== request.method) return McpEraUtil.mismatch("Mcp-Method", "method")
    const name = McpEraUtil.isObject(request.params) ? request.params.name : undefined
    if (
      request.method === "tools/call" &&
      typeof name === "string" &&
      (headers.name === undefined || McpEraUtil.decodeHeaderValue(headers.name) !== name)
    )
      return McpEraUtil.mismatch("Mcp-Name", "params.name")
    return null
  }

  /** `-32022`, naming every revision linq speaks, so a client can pick one or fall back. */
  private static unsupported(requested: string): JsonRpcError {
    return {
      code: JSON_RPC_ERROR.unsupportedProtocolVersion,
      message: `unsupported protocol version: ${requested}`,
      data: { supported: [...MCP_PROTOCOL_VERSIONS], requested },
    }
  }

  private static mismatch(header: string, field: string): JsonRpcError {
    return {
      code: JSON_RPC_ERROR.headerMismatch,
      message: `the ${header} header is missing or does not match ${field}`,
    }
  }

  private static meta(request: JsonRpcRequest): Record<string, unknown> | undefined {
    const params = request.params
    return McpEraUtil.isObject(params) && McpEraUtil.isObject(params._meta)
      ? params._meta
      : undefined
  }

  private static headerRequired(): JsonRpcError {
    return {
      code: JSON_RPC_ERROR.invalidRequest,
      message: "MCP-Protocol-Version header is required after initialize",
    }
  }

  private static isLegacy(version: unknown): boolean {
    return (MCP_LEGACY_PROTOCOL_VERSIONS as readonly unknown[]).includes(version)
  }

  private static isModern(version: string): boolean {
    return (MCP_MODERN_PROTOCOL_VERSIONS as readonly string[]).includes(version)
  }

  private static isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
  }
}
