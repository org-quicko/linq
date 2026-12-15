import { pixelCreateSchema } from "@linq/shared"
import type { Context } from "hono"
import { Log } from "../libs/index.ts"
import { authorize } from "../middleware/index.ts"
import type { PixelService } from "../services/index.ts"
import { RequestUtil } from "../utils/index.ts"

export class PixelController {
  constructor(private readonly pixels: PixelService) {}

  /** POST /pixels
   * @param c - The authenticated request.
   * @returns The pixel Link, 201.
   * @throws 400 for invalid input, 403 without create Pixel, 409 for a taken slug.
   */
  @Log("pixelController.create")
  create = async (c: Context) => {
    const body = await RequestUtil.parse(c, "json", pixelCreateSchema)
    authorize(c.var.principal, "create", "Pixel")
    return c.json(await this.pixels.create(body), 201)
  }
}
