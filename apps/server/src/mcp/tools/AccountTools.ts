import type { McpTool } from "@linq/shared"
import { z } from "zod"
import { McpToolSchema } from "./McpToolSchema.ts"

/** The calling key itself. Key management is not a tool: see resources/docs/adr/0023. */
export class AccountTools {
  static all(): McpTool[] {
    return [AccountTools.whoami()]
  }

  private static whoami(): McpTool {
    return McpToolSchema.define({
      name: "whoami",
      title: "Who am I",
      description:
        "The API key this connection uses: its name, claims (what it may do), preset and expiry. Never the secret.",
      input: z.strictObject({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: null,
      request: () => ({ method: "GET", path: "/me" }),
    })
  }
}
