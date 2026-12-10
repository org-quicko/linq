import type { McpRouteResponse, McpToolResult } from "@linq/shared"

/**
 * Turns a REST route's answer to a dispatched tool call into a `tools/call`
 * result. A success is the route's own body: an object as-is, an array wrapped
 * as `{ data }` (structured content must be an object), a 204 as `{ ok: true }`.
 * A 4xx is the route's own error envelope, flagged `isError` so the model reads
 * it and corrects course. Every 5xx is masked: the route's `app.onError`
 * has already logged it once, and nothing of it reaches the client.
 */
export class RouteResponseToMcpToolResultConverter {
  convertFrom(response: McpRouteResponse): McpToolResult {
    if (response.status >= 500)
      return RouteResponseToMcpToolResultConverter.failure(
        { error: { code: "internal", message: "internal server error" } },
        "internal (500): internal server error",
      )
    if (response.status >= 400) return RouteResponseToMcpToolResultConverter.refusal(response)

    const value: Record<string, unknown> =
      response.body === undefined
        ? { ok: true }
        : Array.isArray(response.body) ||
            !RouteResponseToMcpToolResultConverter.isObject(response.body)
          ? { data: response.body }
          : response.body
    return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value }
  }

  /** A route's 4xx: `code (status): message`, its details, and when to retry a 429. */
  private static refusal(response: McpRouteResponse): McpToolResult {
    const error = RouteResponseToMcpToolResultConverter.isObject(response.body)
      ? response.body.error
      : undefined
    if (!RouteResponseToMcpToolResultConverter.isObject(error))
      return RouteResponseToMcpToolResultConverter.failure(
        { error: { code: "http_error", message: `HTTP ${response.status}` } },
        `HTTP ${response.status}`,
      )

    const code = typeof error.code === "string" ? error.code : "error"
    const message = typeof error.message === "string" ? error.message : ""
    const lines = [`${code} (${response.status}): ${message}`]
    if (error.details !== undefined) lines.push(JSON.stringify(error.details))
    if (response.retryAfter) lines.push(`Retry after ${response.retryAfter} seconds.`)
    return RouteResponseToMcpToolResultConverter.failure({ error }, lines.join("\n"))
  }

  private static failure(structured: Record<string, unknown>, text: string): McpToolResult {
    return { content: [{ type: "text", text }], structuredContent: structured, isError: true }
  }

  private static isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
  }
}
