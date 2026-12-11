import { Hono } from "hono"
import { McpController } from "../controllers/index.ts"
import type { McpService } from "../services/index.ts"

/**
 * Builds the MCP route, mounted on `/api/mcp`. Called once, by `createApp`.
 *
 * - POST   /  - one JSON-RPC message.
 * - GET    /  - 405: no event stream.
 * - DELETE /  - 405: no session.
 *
 * @param mcpService - The app's one `McpService`.
 * @returns The `/api/mcp` sub-app.
 */
export function mcpRoutes(mcpService: McpService) {
  const mcpController = new McpController(mcpService)

  return new Hono()
    .post("/", mcpController.handle)
    .on(["GET", "DELETE"], "/", mcpController.methodNotAllowed)
}
