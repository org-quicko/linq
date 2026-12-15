import {
  linkCreateSchema,
  linkListQuerySchema,
  linkPatchSchema,
  type McpTool,
  rulesPutSchema,
} from "@linq/shared"
import { z } from "zod"
import { McpToolSchema } from "./McpToolSchema.ts"

/** Links, their rules and their tags: list, read, create, edit, archive, restore. Never purge. */
export class LinkTools {
  static all(): McpTool[] {
    return [
      LinkTools.listLinks(),
      LinkTools.getLink(),
      LinkTools.createLink(),
      LinkTools.updateLink(),
      LinkTools.archiveLink(),
      LinkTools.restoreLink(),
      LinkTools.listLinkRules(),
      LinkTools.setLinkRules(),
      LinkTools.listTags(),
    ]
  }

  private static listLinks(): McpTool {
    const query = linkListQuerySchema.shape
    return McpToolSchema.define({
      name: "list_links",
      title: "List links",
      description:
        "Page through short links, newest first by default. Each link carries its short_url, destination, tags, status and visit counts. Filter by search text (name, slug or destination), tags, domains, status, expiry and type (redirect links by default; tree for link trees, pixel for pixels); keep limit small and use offset to continue.",
      input: z.strictObject({
        search: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe("Text in the name, slug or destination."),
        tags: z
          .array(McpToolSchema.tagFilter)
          .max(20)
          .optional()
          .describe("Links carrying any of these tags."),
        domain_ids: McpToolSchema.ids.describe("Links on any of these domains."),
        status: query.status.unwrap().optional().describe("Default active."),
        sort: query.sort.unwrap().optional().describe("Default created_at."),
        order: query.order.unwrap().optional().describe("Default desc."),
        expiry: query.expiry.unwrap().optional().describe("Default any."),
        type: query.type.unwrap().optional().describe("redirect (default), tree, pixel, or all."),
        limit: McpToolSchema.limit,
        offset: McpToolSchema.offset,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: ["Link", "LinkTree", "Pixel"].map((subject) => ({
        action: "read",
        subject: subject as "Link" | "LinkTree" | "Pixel",
      })),
      request: (args) => ({
        method: "GET",
        path: "/links",
        query: {
          search: args.search,
          tags: McpToolSchema.csv(args.tags),
          domain_id: McpToolSchema.csv(args.domain_ids),
          status: args.status,
          sort: args.sort,
          order: args.order,
          expiry: args.expiry,
          type: args.type,
          limit: args.limit,
          offset: args.offset,
        },
      }),
    })
  }

  private static getLink(): McpTool {
    return McpToolSchema.define({
      name: "get_link",
      title: "Get link",
      description:
        "One link by id, with its rules, tags and visit counts. For a link tree's page and items use get_link_tree.",
      input: z.strictObject({ id: McpToolSchema.id }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: ["Link", "LinkTree", "Pixel"].map((subject) => ({
        action: "read",
        subject: subject as "Link" | "LinkTree" | "Pixel",
      })),
      request: (args) => ({ method: "GET", path: `/links/${McpToolSchema.segment(args.id)}` }),
    })
  }

  private static createLink(): McpTool {
    return McpToolSchema.define({
      name: "create_link",
      title: "Create link",
      description:
        "Create a short link on a domain (find domain_id with list_domains). Omit slug for a random one; a custom slug is permanent and must be free on that domain. Omitted name and description may be filled from the destination page. Optional rules are ordered alternate destinations: the first rule whose conditions all hold wins. Set listed only if the link may appear in the domain's public /llms.txt.",
      input: z.strictObject(linkCreateSchema.shape),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      requires: { action: "create", subject: "Link" },
      request: (args) => ({ method: "POST", path: "/links", body: args }),
    })
  }

  private static updateLink(): McpTool {
    return McpToolSchema.define({
      name: "update_link",
      title: "Update link",
      description:
        "Change some of a link's fields; anything omitted is left as it is. slug and domain are permanent. rules, when given, replaces the whole rule list. To archive or restore use archive_link or restore_link.",
      input: z.strictObject({
        id: McpToolSchema.id,
        ...linkPatchSchema.omit({ status: true }).shape,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      requires: ["Link", "LinkTree", "Pixel"].map((subject) => ({
        action: "update",
        subject: subject as "Link" | "LinkTree" | "Pixel",
      })),
      request: ({ id, ...patch }) => ({
        method: "PATCH",
        path: `/links/${McpToolSchema.segment(id)}`,
        body: patch,
      }),
    })
  }

  private static archiveLink(): McpTool {
    return McpToolSchema.define({
      name: "archive_link",
      title: "Archive link",
      description:
        "Archive a link or a link tree: its short URL stops working, but the link, its slug and its visits are kept. Reversible with restore_link. A link that an active link tree lists can't be archived; the refusal names the trees, so take it off them first.",
      input: z.strictObject({ id: McpToolSchema.id }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      requires: ["Link", "LinkTree", "Pixel"].map((subject) => ({
        action: "archive",
        subject: subject as "Link" | "LinkTree" | "Pixel",
      })),
      request: (args) => ({ method: "DELETE", path: `/links/${McpToolSchema.segment(args.id)}` }),
    })
  }

  private static restoreLink(): McpTool {
    return McpToolSchema.define({
      name: "restore_link",
      title: "Restore link",
      description: "Restore an archived link so its short URL redirects again.",
      input: z.strictObject({ id: McpToolSchema.id }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      // What PATCH /links/:id checks for any status change.
      requires: ["Link", "LinkTree", "Pixel"].map((subject) => ({
        action: "restore",
        subject: subject as "Link" | "LinkTree" | "Pixel",
      })),
      request: (args) => ({
        method: "PATCH",
        path: `/links/${McpToolSchema.segment(args.id)}`,
        body: { status: "active" },
      }),
    })
  }

  private static listLinkRules(): McpTool {
    return McpToolSchema.define({
      name: "list_link_rules",
      title: "List link rules",
      description:
        "A link's rules in order. Each rule is an alternate destination with conditions (platform, or a query parameter) that must all hold; the first matching rule wins, otherwise the link's own destination is used.",
      input: z.strictObject({ id: McpToolSchema.id }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: { action: "read", subject: "Link" },
      request: (args) => ({
        method: "GET",
        path: `/links/${McpToolSchema.segment(args.id)}/rules`,
      }),
    })
  }

  private static setLinkRules(): McpTool {
    return McpToolSchema.define({
      name: "set_link_rules",
      title: "Set link rules",
      description:
        "Replace a link's whole rule list, in order (at most 50). An empty list removes every rule. Read the current rules with list_link_rules first if you mean to keep some.",
      input: z.strictObject({ id: McpToolSchema.id, rules: rulesPutSchema }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      requires: { action: "update", subject: "Link" },
      request: (args) => ({
        method: "PUT",
        path: `/links/${McpToolSchema.segment(args.id)}/rules`,
        body: args.rules,
      }),
    })
  }

  private static listTags(): McpTool {
    return McpToolSchema.define({
      name: "list_tags",
      title: "List tags",
      description: "Tags in use on active links, with how many links carry each, most used first.",
      input: z.strictObject({ limit: McpToolSchema.topLimit }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: ["Link", "LinkTree", "Pixel"].map((subject) => ({
        action: "read",
        subject: subject as "Link" | "LinkTree" | "Pixel",
      })),
      request: (args) => ({ method: "GET", path: "/tags", query: { limit: args.limit ?? 50 } }),
    })
  }
}
