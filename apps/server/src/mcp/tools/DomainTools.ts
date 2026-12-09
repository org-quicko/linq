import type { McpTool } from "@linq/shared"
import { z } from "zod"
import { McpToolSchema } from "./McpToolSchema.ts"

/**
 * Domains, read-only. Creating, changing or archiving one drives Caddy routes
 * and TLS for a real hostname, so it stays with people. See resources/docs/adr/0023.
 */
export class DomainTools {
  static all(): McpTool[] {
    return [DomainTools.listDomains(), DomainTools.getDomain()]
  }

  private static listDomains(): McpTool {
    return McpToolSchema.define({
      name: "list_domains",
      title: "List domains",
      description:
        "The domains short links live on, by host, with each one's status and fallback URL. A link is created on one of these by its id.",
      input: z.strictObject({ limit: McpToolSchema.limit, offset: McpToolSchema.offset }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: { action: "read", subject: "Domain" },
      request: (args) => ({
        method: "GET",
        path: "/domains",
        query: { limit: args.limit, offset: args.offset },
      }),
    })
  }

  private static getDomain(): McpTool {
    return McpToolSchema.define({
      name: "get_domain",
      title: "Get domain",
      description: "One domain by id.",
      input: z.strictObject({ id: McpToolSchema.id }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: { action: "read", subject: "Domain" },
      request: (args) => ({ method: "GET", path: `/domains/${McpToolSchema.segment(args.id)}` }),
    })
  }
}
