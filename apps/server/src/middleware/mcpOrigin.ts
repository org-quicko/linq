import { createMiddleware } from "hono/factory"
import { HttpError } from "../libs/index.ts"

/**
 * The MCP transport's DNS-rebinding guard for `/api/mcp`: a request carrying an
 * `Origin` header (a browser, or the literal `null` of an opaque one) is
 * refused 403 unless that origin is listed in `LINQ_MCP_ALLOWED_ORIGINS`. A
 * request with no `Origin` at all, which is every native MCP client, passes.
 *
 * Mounted ahead of the `/api/*` CORS middleware, so a refused origin is refused
 * on every method, preflight included, before CORS, the body limit or
 * authentication can answer first. See resources/docs/adr/0023.
 *
 * @param allowedOrigins - The configured exact origins.
 * @returns The middleware.
 */
export function mcpOrigin(allowedOrigins: readonly string[]) {
  const allowed = new Set(allowedOrigins)
  return createMiddleware(async (c, next) => {
    const origin = c.req.header("origin")
    if (origin !== undefined && !allowed.has(origin))
      throw HttpError.forbidden("this origin may not call /api/mcp")
    await next()
  })
}
