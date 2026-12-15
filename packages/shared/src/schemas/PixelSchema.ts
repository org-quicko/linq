import { z } from "zod"
import { slugSchema, tagSchema, uuidSchema } from "./CommonSchema.ts"

/** A pixel has a stable address and metadata, but no destination. */
export const pixelCreateSchema = z.strictObject({
  domain_id: uuidSchema,
  slug: slugSchema.optional(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(500).optional(),
  tags: z.array(tagSchema).max(20).default([]),
  expires_at: z.iso.datetime().nullable().optional(),
})
