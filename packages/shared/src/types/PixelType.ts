import type { z } from "zod"
import type { pixelCreateSchema } from "../schemas/index.ts"

export type PixelCreate = z.input<typeof pixelCreateSchema>
export type PixelCreateInput = z.infer<typeof pixelCreateSchema>
