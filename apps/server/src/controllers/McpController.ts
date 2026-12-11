import type { McpCaller } from "@linq/shared"
import {
  type AuthInfo,
  createMcpHandler,
  isLegacyRequest,
  type McpHttpHandler,
  type ProtocolEra,
  ProtocolErrorCode,
  type SdkLogger,
  type Server,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server"
import type { Context } from "hono"
import { HttpError, Log, Logger } from "../libs/index.ts"
import type { McpService } from "../services/index.ts"

/**
 * HTTP layer for `/api/mcp`: MCP's Streamable HTTP transport, stateless and
 * JSON-only, for both protocol eras, served by the official SDK
 * (resources/docs/adr/0023). The SDK's `isLegacyRequest` picks each request's
 * era. A modern (2026-07-28) request goes to `createMcpHandler`, which checks
 * its `_meta` envelope and headers. A legacy (2025) request goes to a
 * per-request stateless transport that answers in JSON (the handler's own
 * legacy serving answers in SSE). Around the SDK, linq keeps one message per
 * POST, no subscription stream and no session. The Origin check,
 * authentication and the per-key rate limit have run before this.
 */
export class McpController {
  /** The modern-era handler, built once: the SDK builds a server per request from `McpService`. */
  private readonly modern: McpHttpHandler

  /**
   * @param mcpService - Builds the MCP server for one caller.
   */
  constructor(private readonly mcpService: McpService) {
    this.modern = createMcpHandler(
      (ctx) => {
        try {
          return this.server(McpController.callerOf(ctx.authInfo), ctx.requestInfo)
        } catch (err) {
          // The SDK answers a 500 and reports it only to `onerror`.
          Logger.forRequest().error({ err }, "mcp server could not be built")
          throw err
        }
      },
      {
        legacy: "reject",
        responseMode: "json",
        // linq never sends notifications, so `subscriptions/listen` is refused
        // rather than held open as an event stream.
        maxSubscriptions: 0,
        logger: McpController.SDK_LOGGER,
        onerror: McpController.reportError,
      },
    )
  }

  /**
   * POST /api/mcp
   * Receives one JSON-RPC message.
   *
   * @param c - Hono request context; expects a JSON-RPC message as the body.
   * @returns The SDK's answer: the JSON-RPC reply, an empty 202 for a
   *   notification or response, or a JSON-RPC error with a 4xx status. A body
   *   that is not JSON, or a batch, is refused 400 before the SDK sees it.
   */
  @Log("mcpController.handle")
  handle = async (c: Context) => {
    let body: unknown
    try {
      body = await c.req.json()
    } catch {
      return c.json(McpController.error(ProtocolErrorCode.ParseError, "the body is not JSON"), 400)
    }
    // The SDK would run every element: one rate-limited POST must stay one message.
    if (Array.isArray(body))
      return c.json(
        McpController.error(
          ProtocolErrorCode.InvalidRequest,
          "batches are not supported: POST one message at a time",
        ),
        400,
      )

    const caller: McpCaller = {
      principal: c.var.principal,
      authorization: c.req.header("authorization"),
      apiKey: c.req.header("x-api-key"),
      requestId: McpController.requestId(),
    }
    const request = c.req.raw
    const era = (await isLegacyRequest(request, body)) ? "legacy" : "modern"
    return this.serve(request, body, caller, era)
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

  /** Hands one message to its era's SDK serving. */
  @Log("mcp.request", {
    in: (_request: Request, body: unknown, _caller: McpCaller, era: ProtocolEra) => ({
      era,
      ...McpController.describe(body),
    }),
  })
  private async serve(
    request: Request,
    body: unknown,
    caller: McpCaller,
    era: ProtocolEra,
  ): Promise<Response> {
    if (era === "legacy") return this.legacy(request, body, caller)
    return this.modern.fetch(request, {
      parsedBody: body,
      authInfo: McpController.authInfo(caller),
    })
  }

  /**
   * A 2025-era message, served as the SDK's stateless legacy serving does (a
   * fresh server and transport for this one request) but answered as JSON. A
   * failure of linq's or the SDK's is logged once and answered as a bare
   * `-32603`, as the modern handler answers its own.
   */
  private async legacy(request: Request, body: unknown, caller: McpCaller): Promise<Response> {
    let server: Server | undefined
    try {
      server = this.server(caller, request)
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      })
      transport.onerror = McpController.reportError
      await server.connect(transport)
      return await transport.handleRequest(request, {
        parsedBody: body,
        authInfo: McpController.authInfo(caller),
      })
    } catch (err) {
      Logger.forRequest().error({ err }, "mcp request failed")
      return Response.json(
        McpController.error(ProtocolErrorCode.InternalError, "internal error", body),
        { status: 500 },
      )
    } finally {
      await server
        ?.close()
        .catch((err: unknown) => Logger.forRequest().error({ err }, "mcp server did not close"))
    }
  }

  /** `McpService`'s server for this caller, its protocol-level reports routed to linq's log. */
  private server(caller: McpCaller, request: Request | undefined): Server {
    const server = this.mcpService.server(
      caller,
      request?.headers.get("mcp-protocol-version") ?? undefined,
    )
    server.onerror = McpController.reportError
    return server
  }

  /**
   * The caller as the SDK carries it to the server factory. linq has already
   * authenticated the key, so the SDK gets no token; it passes `extra` through
   * untouched.
   */
  private static authInfo(caller: McpCaller): AuthInfo {
    return {
      token: "",
      clientId: caller.principal.keyId,
      scopes: [],
      extra: { [McpController.CALLER]: caller },
    }
  }

  /** The caller `authInfo` carried; every request this controller hands the SDK has one. */
  private static callerOf(authInfo: AuthInfo | undefined): McpCaller {
    const caller = authInfo?.extra?.[McpController.CALLER]
    if (caller === undefined) throw new Error("an MCP request reached the SDK without its caller")
    return caller as McpCaller
  }

  /**
   * A JSON-RPC error linq answers itself, carrying the message's id when it
   * had a usable one (MCP forbids a `null` id).
   */
  private static error(code: number, message: string, body?: unknown) {
    const id = McpController.isObject(body) ? body.id : undefined
    const usable = typeof id === "string" || (typeof id === "number" && Number.isInteger(id))
    return { jsonrpc: "2.0", ...(usable ? { id } : {}), error: { code, message } }
  }

  /** The method and, on `tools/call`, the tool a message names, bounded, for the debug log. */
  private static describe(body: unknown): { method?: string; tool?: string } {
    if (!McpController.isObject(body) || typeof body.method !== "string") return {}
    const name = McpController.isObject(body.params) ? body.params.name : undefined
    return {
      method: McpController.bounded(body.method),
      ...(body.method === "tools/call" && typeof name === "string"
        ? { tool: McpController.bounded(name) }
        : {}),
    }
  }

  private static isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
  }

  /** This request's id, as `requestLogger` bound it, so the dispatched route logs under it too. */
  private static requestId(): string | undefined {
    const reqId = Logger.forRequest().bindings().reqId
    return typeof reqId === "string" ? reqId : undefined
  }

  /**
   * What the SDK reports through `onerror`, from the handler, a transport or a
   * server. It reports a client's malformed traffic (an unsupported revision,
   * a stray response) and its own failures (a result it could not encode) the
   * same way, so these log at warn, bounded since they can quote the client's
   * input. linq's own failures log at error where they happen.
   */
  private static reportError(err: Error): void {
    Logger.forRequest().warn({ sdk: McpController.bounded(err.message) }, "mcp sdk reported")
  }

  private static bounded(value: unknown): string {
    return String(value).slice(0, McpController.MAX_LOG_CHARS)
  }

  private static readonly CALLER = "linq.caller"

  private static readonly MAX_LOG_CHARS = 500

  /**
   * The SDK's own diagnostics, which would otherwise go to `console`. Its
   * warnings concern options linq chose deliberately (JSON responses drop
   * mid-call notifications, which linq never sends), so both levels log at debug.
   */
  private static readonly SDK_LOGGER: SdkLogger = {
    debug: (message: unknown) =>
      Logger.forRequest().debug({ sdk: McpController.bounded(message) }, "mcp sdk"),
    warn: (message: unknown) =>
      Logger.forRequest().debug({ sdk: McpController.bounded(message) }, "mcp sdk"),
  }
}
