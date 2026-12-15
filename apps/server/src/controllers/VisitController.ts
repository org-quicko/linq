import { PermissionUtil, visitListQuerySchema } from "@linq/shared"
import type { Context } from "hono"
import { Log } from "../libs/index.ts"
import { authorize } from "../middleware/index.ts"
import type { LinkService, VisitService } from "../services/index.ts"
import { RequestUtil } from "../utils/index.ts"

/** HTTP layer for `/visits`: the raw log. */
export class VisitController {
  /**
   * @param visitService - Visit recording and the raw log.
   */
  constructor(
    private readonly visitService: VisitService,
    private readonly links: LinkService,
  ) {}

  /**
   * GET /visits
   * Lists one filtered page of the raw log, newest first.
   *
   * @param c - Hono request context; accepts the `visitListQuerySchema` query params.
   * @returns JSON `{ data, total, limit, offset }`.
   * @throws {HttpError} 400 if the query does not validate.
   */
  @Log("visitController.list")
  list = async (c: Context) => {
    const q = await RequestUtil.parse(c, "query", visitListQuerySchema)
    authorize(c.var.principal, "read", "Visit")
    for (const id of q.link_id ? [q.link_id] : []) {
      const link = await this.links.load(id)
      authorize(c.var.principal, "read", PermissionUtil.subjectForType(link.type))
    }
    const { data, total } = await this.visitService.list(
      q,
      PermissionUtil.resourceTypes(c.var.principal),
    )
    return c.json({ data, total, limit: q.limit, offset: q.offset })
  }
}
