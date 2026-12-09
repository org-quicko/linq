import { type McpTool, NOT_RECORDED, PLATFORMS, tagSchema, uuidSchema } from "@linq/shared"
import { z } from "zod"

/**
 * The fragments every tool's input is built from, so a page, an id or a filter
 * is described the same way everywhere. JSON-native on purpose: arrays for
 * multi-value filters and numbers for paging, never the comma-separated
 * strings or coerced numbers of a REST query (`csvList` would read an array as
 * "no filter"). The REST route still validates everything it is sent.
 */
export class McpToolSchema {
  /** A path id. A UUID, so a tool can never be routed to a literal such as `/links/purge`. */
  static readonly id = uuidSchema.describe("The resource's id (a UUID).")

  static readonly limit = z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("Page size, 1-200. Default 50.")

  static readonly offset = z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Rows to skip. Default 0. Use with limit to page through results.")

  /** For ranked lists that a REST call would return whole. */
  static readonly topLimit = z
    .number()
    .int()
    .min(1)
    .max(1000)
    .optional()
    .describe("Keep only the busiest this many, 1-1000. Default 50.")

  /** A tag to filter by. A comma would split it in the REST query, so one is refused. */
  static readonly tagFilter = tagSchema.regex(/^[^,]*$/, "a tag filter cannot contain a comma")

  /** One value of an analytics dimension filter, or `(none)` for "not recorded". */
  static readonly dimensionValue = z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^,]*$/, "a filter value cannot contain a comma")

  static readonly dimensionValues = z
    .array(McpToolSchema.dimensionValue)
    .max(20)
    .optional()
    .describe(
      `Matches any of these values. "${NOT_RECORDED}" matches visits where it was not recorded.`,
    )

  static readonly ids = z.array(uuidSchema).max(50).optional()

  /** The scope and filters every analytics tool takes. */
  static readonly analyticsShape = {
    from: z.iso
      .date()
      .optional()
      .describe("First day, YYYY-MM-DD (UTC). Required when any dimension filter is set."),
    to: z.iso.date().optional().describe("Last day, inclusive, YYYY-MM-DD (UTC). Default today."),
    link_ids: McpToolSchema.ids.describe("Only these links."),
    domain_ids: McpToolSchema.ids.describe("Only these domains."),
    orphan: z.boolean().optional().describe("true: only visits that resolved to no link."),
    bot: z
      .enum(["true", "false", "any"])
      .optional()
      .describe('"false" humans only, "true" bots only, "any" both (default).'),
    referer: McpToolSchema.dimensionValues,
    os: McpToolSchema.dimensionValues,
    browser: McpToolSchema.dimensionValues,
    platform: z
      .array(z.enum([...PLATFORMS, NOT_RECORDED]))
      .max(4)
      .optional()
      .describe("Matches any of these platforms."),
    utm_source: McpToolSchema.dimensionValues,
    utm_medium: McpToolSchema.dimensionValues,
    utm_campaign: McpToolSchema.dimensionValues,
    utm_content: McpToolSchema.dimensionValues,
    utm_term: McpToolSchema.dimensionValues,
    device_type: McpToolSchema.dimensionValues,
  }

  /**
   * Declares a tool, keeping its `request` typed against its own input while
   * the catalog holds every tool under one type. Sound because the catalog
   * only ever calls `request` with what `input` parsed.
   *
   * @param tool - The tool, typed by its input schema.
   * @returns The same tool.
   */
  static define<Input extends z.ZodType>(tool: McpTool<Input>): McpTool {
    return tool as unknown as McpTool
  }

  /**
   * The REST spelling of a multi-value filter: comma-joined, or absent.
   *
   * @param values - The filter's values.
   * @returns The query value.
   */
  static csv(values: readonly string[] | undefined): string | undefined {
    return values?.length ? values.join(",") : undefined
  }

  /**
   * A path segment from an id the input schema has already validated as a UUID.
   *
   * @param id - The validated id.
   * @returns The encoded segment.
   */
  static segment(id: string): string {
    return encodeURIComponent(id)
  }

  /**
   * The REST query for the shared analytics scope and filters.
   *
   * @param args - Parsed `analyticsShape` arguments.
   * @returns The query parameters.
   */
  static analyticsQuery(
    args: z.output<z.ZodObject<typeof McpToolSchema.analyticsShape>>,
  ): Record<string, string | undefined> {
    return {
      from: args.from,
      to: args.to,
      link_id: McpToolSchema.csv(args.link_ids),
      domain_id: McpToolSchema.csv(args.domain_ids),
      orphan: args.orphan === undefined ? undefined : String(args.orphan),
      bot: args.bot,
      referer: McpToolSchema.csv(args.referer),
      os: McpToolSchema.csv(args.os),
      browser: McpToolSchema.csv(args.browser),
      platform: McpToolSchema.csv(args.platform),
      utm_source: McpToolSchema.csv(args.utm_source),
      utm_medium: McpToolSchema.csv(args.utm_medium),
      utm_campaign: McpToolSchema.csv(args.utm_campaign),
      utm_content: McpToolSchema.csv(args.utm_content),
      utm_term: McpToolSchema.csv(args.utm_term),
      device_type: McpToolSchema.csv(args.device_type),
    }
  }
}
