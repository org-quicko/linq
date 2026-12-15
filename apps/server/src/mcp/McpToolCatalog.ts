import type { AppAbility, McpObjectSchema, McpTool, McpToolDescriptor } from "@linq/shared"
import { z } from "zod"
import { AccountTools } from "./tools/AccountTools.ts"
import { AnalyticsTools } from "./tools/AnalyticsTools.ts"
import { DomainTools } from "./tools/DomainTools.ts"
import { LinkTools } from "./tools/LinkTools.ts"
import { LinkTreeTools } from "./tools/LinkTreeTools.ts"
import { QrCodeTools } from "./tools/QrCodeTools.ts"

/**
 * The tools linq offers over MCP, by name, with the `tools/list` entry for each
 * computed once. What a key is shown follows its claims; what a call may do is
 * still decided by the REST route it dispatches to.
 */
export class McpToolCatalog {
  private readonly entries = new Map<string, { tool: McpTool; descriptor: McpToolDescriptor }>()

  /**
   * @param tools - The tools, in the order `tools/list` presents them.
   * @throws {Error} If two tools share a name.
   */
  constructor(tools: readonly McpTool[]) {
    for (const tool of tools) {
      if (this.entries.has(tool.name)) throw new Error(`duplicate MCP tool name "${tool.name}"`)
      this.entries.set(tool.name, { tool, descriptor: McpToolCatalog.describe(tool) })
    }
  }

  /** Every tool linq ships, identity and discovery first, so a model reads the shape before it writes. */
  static default(): McpToolCatalog {
    return new McpToolCatalog([
      ...AccountTools.all(),
      ...DomainTools.all(),
      ...LinkTools.all(),
      ...LinkTreeTools.all(),
      ...QrCodeTools.all(),
      ...AnalyticsTools.all(),
    ])
  }

  /**
   * Whether a key may be offered, and may call, a tool. CASL here is
   * capability-only, so this is exact.
   *
   * @param tool - The tool.
   * @param ability - The calling key's ability.
   * @returns True when the key holds the tool's claim, or the tool needs none.
   */
  static permits(tool: McpTool, ability: AppAbility): boolean {
    return (
      tool.requires === null ||
      (Array.isArray(tool.requires) ? tool.requires : [tool.requires]).some((claim) =>
        ability.can(claim.action, claim.subject),
      )
    )
  }

  /**
   * @param name - A tool name from a `tools/call`.
   * @returns The tool, or `undefined` when linq has none by that name.
   */
  find(name: string): McpTool | undefined {
    return this.entries.get(name)?.tool
  }

  /** @returns Every tool, in catalog order. */
  all(): McpTool[] {
    return [...this.entries.values()].map((entry) => entry.tool)
  }

  /**
   * The `tools/list` answer for one key: only the tools its claims permit.
   *
   * @param ability - The calling key's ability.
   * @returns The descriptors, in catalog order.
   */
  listFor(ability: AppAbility): McpToolDescriptor[] {
    return [...this.entries.values()]
      .filter((entry) => McpToolCatalog.permits(entry.tool, ability))
      .map((entry) => entry.descriptor)
  }

  /**
   * A tool as `tools/list` presents it: its input schema as JSON Schema (the
   * input side of any transform), without a `$schema` key, which MCP's default
   * dialect makes redundant.
   *
   * @throws {Error} If the input schema is not an object schema, which MCP requires.
   */
  private static describe(tool: McpTool): McpToolDescriptor {
    const { $schema: _dialect, ...inputSchema } = z.toJSONSchema(tool.input, { io: "input" })
    if (!McpToolCatalog.isObjectSchema(inputSchema))
      throw new Error(`MCP tool "${tool.name}" needs an object input schema`)
    return {
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema,
      annotations: { title: tool.title, ...tool.annotations },
    }
  }

  private static isObjectSchema(schema: Record<string, unknown>): schema is McpObjectSchema {
    return schema.type === "object"
  }
}
