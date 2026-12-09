import { JSON_RPC_ERROR } from "@linq/shared"
import type { Context } from "hono"
import { HttpError, Log, Logger } from "../libs/index.ts"
import type { McpService } from "../services/index.ts"
import { JsonRpcUtil, McpEraUtil } from "../utils/index.ts"

/**
 * HTTP layer for `/api/mcp`: MCP's Streamable HTTP transport, stateless and
 * JSON-only, for both protocol eras. One JSON-RPC message per POST: a request
 * is answered with its reply, a notification or a client's response is
 * accepted with an empty 202 and never acted on. No session id, no event
 * stream. Each request's era is picked from its `_meta` and headers
 * (`McpEraUtil`), and a modern request must be well formed before it runs.
 * The Origin check, authentication and the per-key rate limit have run before
 * this; `McpService` answers the request itself. See resources/docs/adr/0023.
 */
export class McpController {
  /**
   * @param mcpService - Answers one MCP request.
   */
  constructor(private readonly mcpService: McpService) {}

  /**
   * POST /api/mcp
   * Receives one JSON-RPC message.
   *
   * @param c - Hono request context; expects a JSON-RPC message as the body.
   * @returns The JSON-RPC reply (200), an empty 202 for a notification or
   *   response, or a JSON-RPC error with status 400.
   */
  @Log("mcpController.handle")
  handle = async (c: Context) => {
    let body: unknown
    try {
      body = await c.req.json()
    } catch {
      return c.json(
        JsonRpcUtil.error(undefined, JSON_RPC_ERROR.parseError, "the body is not JSON"),
        400,
      )
    }
    if (Array.isArray(body))
      return McpController.badRequest(c, "batches are not supported: POST one message at a time")

    const message = JsonRpcUtil.classify(body)
    if (message.kind === "invalid")
      return c.json(
        JsonRpcUtil.error(message.id, JSON_RPC_ERROR.invalidRequest, message.message),
        400,
      )
    const headers = {
      protocolVersion: c.req.header("mcp-protocol-version"),
      method: c.req.header("mcp-method"),
      name: c.req.header("mcp-name"),
    }
    if (message.kind !== "request") {
      const refusedMessage = McpEraUtil.checkUnanswered(message.kind, headers.protocolVersion)
      if (refusedMessage)
        return c.json(
          JsonRpcUtil.error(
            undefined,
            refusedMessage.code,
            refusedMessage.message,
            refusedMessage.data,
          ),
          400,
        )
      return c.body(null, 202)
    }

    const { request } = message
    const era = McpEraUtil.eraOf(request, headers.protocolVersion)
    const refused = McpEraUtil.check(request, era, headers)
    if (refused)
      return c.json(JsonRpcUtil.error(request.id, refused.code, refused.message, refused.data), 400)

    const reply = await this.mcpService.handle(
      request,
      {
        principal: c.var.principal,
        authorization: c.req.header("authorization"),
        apiKey: c.req.header("x-api-key"),
        requestId: McpController.requestId(),
      },
      era,
      // Checked above: the legacy header after initialize, or the modern one,
      // which must equal `_meta`'s.
      headers.protocolVersion,
    )
    // The modern era carries a JSON-RPC error's meaning in the HTTP status too;
    // the legacy era answers 200 and leaves it to the body.
    const status =
      era === "modern" && "error" in reply ? McpEraUtil.httpStatus(reply.error.code) : 200
    return c.json(reply, status)
  }

  /**
   * GET and DELETE /api/mcp
   * There is no event stream to open and no session to end.
   *
   * @param c - Hono request context.
   * @returns 405 with `Allow: POST`.
   */
  @Log("mcpController.methodNotAllowed")
  methodNotAllowed = async (c: Context) =>
    c.json(
      new HttpError(
        "method_not_allowed",
        "/api/mcp is stateless: POST every message. There is no event stream and no session.",
      ).body,
      405,
      { allow: "POST" },
    )

  /** A transport-level refusal: HTTP 400 carrying a JSON-RPC error with no id. */
  private static badRequest(c: Context, message: string) {
    return c.json(JsonRpcUtil.error(undefined, JSON_RPC_ERROR.invalidRequest, message), 400)
  }

  /** This request's id, as `requestLogger` bound it, so the dispatched route logs under it too. */
  private static requestId(): string | undefined {
    const reqId = Logger.forRequest().bindings().reqId
    return typeof reqId === "string" ? reqId : undefined
  }
}
