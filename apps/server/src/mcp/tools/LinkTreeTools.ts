import {
  LINK_TREE_MAX_HEADING_DEPTH,
  LINK_TREE_MAX_ITEMS,
  linkTreeCreateSchema,
  linkTreePatchSchema,
  type McpTool,
} from "@linq/shared"
import { z } from "zod"
import { McpToolSchema } from "./McpToolSchema.ts"

/**
 * How a tree's `items` list works, said once for both writing tools: a model
 * has to build the whole list, and the nesting rule is the one thing the
 * schema alone can't show it.
 */
const ITEMS_GUIDE = [
  `items is the page's whole ordered list, at most ${LINK_TREE_MAX_ITEMS} entries. Each entry is one of:`,
  "{link_id} an existing active short link on the tree's domain (find one with list_links);",
  "{url} a destination that becomes a new short link on that domain;",
  "{heading, layout, depth, collapsible} a heading that starts a section: the entries after it, up to the next heading, belong to it. layout is list, grid, carousel, folder or icons; a top-level icons section shows as a row of round icons under the profile picture, for social profiles.",
  `A folder opens to its own view and can hold headings: give a heading depth d+1 to put it inside the folder heading at depth d just before it (depth 0 is the top level, at most ${LINK_TREE_MAX_HEADING_DEPTH}). Only a folder can hold headings. A link entry takes a depth too: d+1 puts it in the section whose heading is at depth d above it, 0 on the top level, so links and folders can come in any order; without one it sits in the section above it.`,
  "Pictures (favicon, preview image) come from each link's destination; there is nothing to set.",
].join(" ")

/**
 * Link Trees: a short link that serves a page listing other short links. Read,
 * create and edit go through `/link-trees`; listing, archiving and restoring a
 * tree are the link tools, since a tree is a link.
 */
export class LinkTreeTools {
  static all(): McpTool[] {
    return [
      LinkTreeTools.getLinkTree(),
      LinkTreeTools.createLinkTree(),
      LinkTreeTools.updateLinkTree(),
    ]
  }

  private static getLinkTree(): McpTool {
    return McpToolSchema.define({
      name: "get_link_tree",
      title: "Get link tree",
      description:
        "One link tree by id (find trees with list_links type tree): its page settings and its whole ordered items list, headings with their layout and depth included. Read it before update_link_tree, which replaces the list.",
      input: z.strictObject({ id: McpToolSchema.id }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: { action: "read", subject: "Link" },
      request: (args) => ({ method: "GET", path: `/link-trees/${McpToolSchema.segment(args.id)}` }),
    })
  }

  private static createLinkTree(): McpTool {
    return McpToolSchema.define({
      name: "create_link_tree",
      title: "Create link tree",
      description: `Create a link tree: one short link on a domain (find domain_id with list_domains) whose page lists other short links, optionally grouped into sections and nested folders. Omit slug for a random one; a custom slug is permanent. name is the page title. The whole tree, and every short link a url entry creates, is made in one step or not at all. ${ITEMS_GUIDE}`,
      input: z.strictObject(linkTreeCreateSchema.shape),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      requires: { action: "create", subject: "Link" },
      request: (args) => ({ method: "POST", path: "/link-trees", body: args }),
    })
  }

  private static updateLinkTree(): McpTool {
    return McpToolSchema.define({
      name: "update_link_tree",
      title: "Update link tree",
      description: `Change some of a link tree's fields; anything omitted is left as it is. slug and domain are permanent. items, when given, replaces the whole list, so read it with get_link_tree first and send it back with your change. Adding a url entry also needs permission to create links. To archive or restore the tree use archive_link or restore_link. ${ITEMS_GUIDE}`,
      input: z.strictObject({ id: McpToolSchema.id, ...linkTreePatchSchema.shape }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      requires: { action: "update", subject: "Link" },
      request: ({ id, ...patch }) => ({
        method: "PATCH",
        path: `/link-trees/${McpToolSchema.segment(id)}`,
        body: patch,
      }),
    })
  }
}
