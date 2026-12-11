import { z } from "zod"
import { QR_PATTERNS } from "../constants/index.ts"
import { paginationSchema, uuidSchema } from "./CommonSchema.ts"

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be a 6-digit hex color")

/** The editable fields, without defaults. Zod 4 applies a default even inside
 *  an optional field, so deriving the patch from the create schema would
 *  reset every omitted colour and pattern on a rename. */
const qrCodeStyleShape = {
  name: z.string().trim().min(1).max(120).nullish(),
  dot_color: hexColor,
  bg_color: hexColor,
  pattern: z.enum(QR_PATTERNS),
}

export const qrCodeCreateSchema = z.strictObject({
  link_id: uuidSchema, // required — a QR code is never free-floating
  ...qrCodeStyleShape,
  dot_color: qrCodeStyleShape.dot_color.default("#000000"),
  bg_color: qrCodeStyleShape.bg_color.default("#ffffff"),
  pattern: qrCodeStyleShape.pattern.default("squares"),
})

/** `link_id` is omitted, not just optional: re-pointing a QR at a different
 *  link would invalidate every printed copy, same reasoning that freezes a
 *  link's `slug`. Only the fields sent are changed. */
export const qrCodePatchSchema = z.strictObject(qrCodeStyleShape).partial()

export const qrCodeListQuerySchema = paginationSchema.extend({
  link_id: uuidSchema.optional(),
  search: z.string().trim().optional(),
})
