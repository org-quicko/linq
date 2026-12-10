import type { McpCaller, McpToolRequest, McpToolResult } from "@linq/shared"
import { RouteResponseToMcpToolResultConverter } from "../converters/index.ts"

/** The app's own `fetch`; Hono may answer synchronously. */
export type AppFetch = (request: Request) => Response | Promise<Response>

/**
 * Runs a tool call as a request to its REST route on the **same app**, carrying
 * the caller's credential exactly as presented. Authentication, the shared rate
 * limit, validation, the permission check, the service and `app.onError` all
 * apply as for any REST call, so a tool is never more permissive than its route.
 * See resources/docs/adr/0023.
 */
export class McpToolRunner {
  private readonly routeResponseToMcpToolResultConverter: RouteResponseToMcpToolResultConverter

  /**
   * @param dispatch - The app's `fetch`.
   */
  constructor(private readonly dispatch: AppFetch) {
    this.routeResponseToMcpToolResultConverter = new RouteResponseToMcpToolResultConverter()
  }

  /**
   * Dispatches one tool request and reads the route's answer.
   *
   * @param request - The route request the tool mapped its arguments to.
   * @param caller - The credential and request id to carry.
   * @returns The tool result.
   */
  async run(request: McpToolRequest, caller: McpCaller): Promise<McpToolResult> {
    const response = await this.dispatch(McpToolRunner.build(request, caller))
    const text = await response.text()
    return this.routeResponseToMcpToolResultConverter.convertFrom({
      status: response.status,
      body: McpToolRunner.parse(text),
      retryAfter: response.headers.get("retry-after"),
    })
  }

  /**
   * The inner request, built fresh: a fixed internal origin (`/api` answers on
   * any host, and no tool's route reads the host), only the caller's own
   * credential headers, the outer request id so both requests' log lines
   * share it, and a JSON body when there is one. Nothing else of the MCP
   * request (its Origin, length, encoding or MCP headers) is carried over.
   */
  private static build(request: McpToolRequest, caller: McpCaller): Request {
    const url = new URL(`/api/v1${request.path}`, McpToolRunner.ORIGIN)
    for (const [name, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined) url.searchParams.set(name, String(value))
    }

    const headers = new Headers({ accept: "application/json" })
    if (caller.authorization !== undefined) headers.set("authorization", caller.authorization)
    if (caller.apiKey !== undefined) headers.set("x-api-key", caller.apiKey)
    if (caller.requestId !== undefined) headers.set("x-request-id", caller.requestId)

    const init: RequestInit = { method: request.method, headers }
    if (request.body !== undefined) {
      headers.set("content-type", "application/json")
      init.body = JSON.stringify(request.body)
    }
    return new Request(url.toString(), init)
  }

  /** The body as JSON, or `undefined` when it is empty or not JSON. */
  private static parse(text: string): unknown {
    if (text.trim() === "") return undefined
    try {
      return JSON.parse(text)
    } catch {
      return undefined
    }
  }

  private static readonly ORIGIN = "http://mcp.linq.internal"
}
