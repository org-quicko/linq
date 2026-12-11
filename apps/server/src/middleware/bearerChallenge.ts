import type { MiddlewareHandler } from "hono"
import { createMiddleware } from "hono/factory"
import { HttpError } from "../libs/index.ts"

/**
 * Adds `WWW-Authenticate: Bearer realm="linq"` to a 401 the wrapped
 * authentication middleware throws, so an MCP client that connects without a
 * key is told at connect time what to send. The header is set before the error
 * is rethrown; `app.onError` answers through `c.newResponse`, which keeps it.
 *
 * Only failures of `inner` itself reach the `catch`: Hono answers a throw from
 * a later handler inside that handler's own dispatch.
 *
 * @param inner - The authentication middleware to wrap.
 * @returns The middleware.
 */
export function bearerChallenge(inner: MiddlewareHandler) {
  return createMiddleware(async (c, next) => {
    try {
      await inner(c, next)
    } catch (err) {
      if (err instanceof HttpError && err.code === "unauthorized")
        c.header("www-authenticate", 'Bearer realm="linq"')
      throw err
    }
  })
}
