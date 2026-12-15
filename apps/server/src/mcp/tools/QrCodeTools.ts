import { type McpTool, qrCodeCreateSchema, qrCodePatchSchema } from "@linq/shared"
import { z } from "zod"
import { McpToolSchema } from "./McpToolSchema.ts"

/**
 * Styled QR codes for a link's short URL. Writes need `update Link`, as over
 * REST: there is no separate QR code permission.
 */
export class QrCodeTools {
  static all(): McpTool[] {
    return [
      QrCodeTools.listQrCodes(),
      QrCodeTools.getQrCode(),
      QrCodeTools.createQrCode(),
      QrCodeTools.updateQrCode(),
      QrCodeTools.deleteQrCode(),
    ]
  }

  private static listQrCodes(): McpTool {
    return McpToolSchema.define({
      name: "list_qr_codes",
      title: "List QR codes",
      description:
        "Page through saved QR codes, newest first, optionally for one link or matching search text.",
      input: z.strictObject({
        link_id: McpToolSchema.id.optional().describe("Only this link's QR codes."),
        search: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe("Text in the QR code's name or its link's name or slug."),
        limit: McpToolSchema.limit,
        offset: McpToolSchema.offset,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: { action: "read", subject: "QrCode" },
      request: (args) => ({
        method: "GET",
        path: "/qr-codes",
        query: {
          link_id: args.link_id,
          search: args.search,
          limit: args.limit,
          offset: args.offset,
        },
      }),
    })
  }

  private static getQrCode(): McpTool {
    return McpToolSchema.define({
      name: "get_qr_code",
      title: "Get QR code",
      description: "One QR code by id, with the short URL it encodes.",
      input: z.strictObject({ id: McpToolSchema.id }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      requires: { action: "read", subject: "QrCode" },
      request: (args) => ({ method: "GET", path: `/qr-codes/${McpToolSchema.segment(args.id)}` }),
    })
  }

  private static createQrCode(): McpTool {
    return McpToolSchema.define({
      name: "create_qr_code",
      title: "Create QR code",
      description:
        "Save a styled QR code for a link. It always encodes the link's current short URL. Colours are #rrggbb.",
      input: qrCodeCreateSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      requires: [{ action: "update", subject: "Link" }, { action: "update", subject: "LinkTree" }],
      request: (args) => ({ method: "POST", path: "/qr-codes", body: args }),
    })
  }

  private static updateQrCode(): McpTool {
    return McpToolSchema.define({
      name: "update_qr_code",
      title: "Update QR code",
      description:
        "Change a QR code's name, colours or pattern; anything omitted is left as it is. It cannot be moved to another link.",
      input: z.strictObject({ id: McpToolSchema.id, ...qrCodePatchSchema.shape }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      requires: [{ action: "update", subject: "Link" }, { action: "update", subject: "LinkTree" }],
      request: ({ id, ...patch }) => ({
        method: "PATCH",
        path: `/qr-codes/${McpToolSchema.segment(id)}`,
        body: patch,
      }),
    })
  }

  private static deleteQrCode(): McpTool {
    return McpToolSchema.define({
      name: "delete_qr_code",
      title: "Delete QR code",
      description: "Delete a saved QR code for good. The link itself is untouched.",
      input: z.strictObject({ id: McpToolSchema.id }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      requires: [{ action: "update", subject: "Link" }, { action: "update", subject: "LinkTree" }],
      request: (args) => ({
        method: "DELETE",
        path: `/qr-codes/${McpToolSchema.segment(args.id)}`,
      }),
    })
  }
}
