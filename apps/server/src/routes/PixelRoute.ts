import { Hono } from "hono"
import { PixelController } from "../controllers/index.ts"
import type { PixelService } from "../services/index.ts"

/** Pixel creation; shared Link routes handle metadata and lifecycle by stored type. */
export function pixelRoutes(pixels: PixelService) {
  const controller = new PixelController(pixels)
  return new Hono().post("/", controller.create)
}
