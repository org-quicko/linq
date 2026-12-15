import type { z } from "zod"
import type { Claim, Principal } from "./PermissionType.ts"

/** The MCP tool annotations, as the spec names them: hints, never guarantees. */
export type McpToolAnnotations = {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

/**
 * The REST request a tool call becomes, relative to `/api/v1`. `path` is built
 * from a fixed template and ids already validated as UUIDs, so a tool can reach
 * only the route it was written for.
 */
export type McpToolRequest = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  path: string
  query?: Record<string, string | number | undefined>
  body?: unknown
}

/**
 * One MCP tool: what a client is told about it, the claim that puts it in a
 * key's tool list, and the route it stands for. The route decides everything
 * else, exactly as over REST.
 */
export type McpTool<Input extends z.ZodType = z.ZodType> = {
  name: string
  title: string
  description: string
  /** A strict object schema: advertised as JSON Schema, checked before dispatch. */
  input: Input
  annotations: McpToolAnnotations
  /** `null`: every key may call it. */
  requires: Claim | Claim[] | null
  /** Maps validated arguments to the request. */
  request: (args: z.output<Input>) => McpToolRequest
}

/** A tool's input as JSON Schema: MCP requires an object schema at the top. */
export type McpObjectSchema = { type: "object"; [keyword: string]: unknown }

/** One entry of a `tools/list` answer. */
export type McpToolDescriptor = {
  name: string
  title: string
  description: string
  inputSchema: McpObjectSchema
  annotations: McpToolAnnotations & { title: string }
}

/** A REST route's answer to a dispatched tool call, read once by the runner. */
export type McpRouteResponse = {
  status: number
  /** Parsed JSON; `undefined` for an empty or non-JSON body. */
  body: unknown
  retryAfter: string | null
}

/** A `tools/call` result. `isError` marks a refusal or failure for the model to read and act on. */
export type McpToolResult = {
  content: { type: "text"; text: string }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

/**
 * Who sent an MCP message, as the service needs it: the principal for the
 * claim gate, the credential exactly as presented for dispatch, and the
 * request id that ties both requests' log lines together.
 */
export type McpCaller = {
  principal: Principal
  authorization?: string
  apiKey?: string
  requestId?: string
}
