import type { JsonRpcId, JsonRpcMessage, JsonRpcReply } from "@linq/shared"

/** The JSON-RPC 2.0 envelope MCP rides on: telling messages apart, and the two reply shapes. */
export class JsonRpcUtil {
  /**
   * Classifies one parsed message. A request carries a string or integer `id`
   * (MCP forbids `null`); a notification has no `id` member at all; a client's
   * response has an `id` and exactly one of `result` or a well-formed `error`.
   * Anything else is invalid, carrying its `id` only when that id was usable.
   *
   * @param value - One parsed JSON value (never an array; batches are refused earlier).
   * @returns What the message is.
   */
  static classify(value: unknown): JsonRpcMessage {
    if (!JsonRpcUtil.isObject(value))
      return { kind: "invalid", message: "a message must be a JSON object" }
    const id = JsonRpcUtil.isId(value.id) ? value.id : undefined
    if (value.jsonrpc !== "2.0") return { kind: "invalid", id, message: 'jsonrpc must be "2.0"' }

    if ("method" in value) {
      if (typeof value.method !== "string")
        return { kind: "invalid", id, message: "method must be a string" }
      if ("params" in value && !JsonRpcUtil.isObject(value.params))
        return { kind: "invalid", id, message: "params must be an object" }
      if (!("id" in value)) return { kind: "notification", method: value.method }
      if (id === undefined) return { kind: "invalid", message: "id must be a string or an integer" }
      return {
        kind: "request",
        request: { jsonrpc: "2.0", id, method: value.method, params: value.params },
      }
    }

    if (id === undefined) return { kind: "invalid", message: "id must be a string or an integer" }
    const hasResult = "result" in value
    const hasError = "error" in value
    if (hasResult === hasError)
      return { kind: "invalid", id, message: "a response carries exactly one of result or error" }
    if (hasError && !JsonRpcUtil.isErrorObject(value.error))
      return {
        kind: "invalid",
        id,
        message: "error must have an integer code and a string message",
      }
    return { kind: "response" }
  }

  /**
   * A successful reply.
   *
   * @param id - The request's id.
   * @param result - The method's result.
   * @returns The reply.
   */
  static result(id: JsonRpcId, result: unknown): JsonRpcReply {
    return { jsonrpc: "2.0", id, result }
  }

  /**
   * An error reply. With no usable request id, `id` is omitted rather than
   * sent as `null`, which MCP does not allow.
   *
   * @param id - The request's id, when it had a usable one.
   * @param code - A `JSON_RPC_ERROR` code.
   * @param message - Short, safe to show a client.
   * @param data - Structured detail, e.g. validation issues.
   * @returns The reply.
   */
  static error(
    id: JsonRpcId | undefined,
    code: number,
    message: string,
    data?: unknown,
  ): JsonRpcReply {
    return {
      jsonrpc: "2.0",
      ...(id === undefined ? {} : { id }),
      error: data === undefined ? { code, message } : { code, message, data },
    }
  }

  /** A string, or a number with no fractional part. */
  private static isId(value: unknown): value is JsonRpcId {
    return typeof value === "string" || (typeof value === "number" && Number.isInteger(value))
  }

  /** A plain JSON object: not `null`, not an array. */
  private static isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
  }

  /** `{ code: integer, message: string, data? }`. */
  private static isErrorObject(value: unknown): boolean {
    return (
      JsonRpcUtil.isObject(value) &&
      typeof value.code === "number" &&
      Number.isInteger(value.code) &&
      typeof value.message === "string"
    )
  }
}
