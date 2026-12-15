import {
  analyticsBreakdownQuerySchema,
  analyticsSummaryQuerySchema,
  analyticsTimeseriesQuerySchema,
  PermissionUtil,
} from "@linq/shared"
import type { Context } from "hono"
import { Log } from "../libs/index.ts"
import { authorize } from "../middleware/index.ts"
import type { AnalyticsService, LinkService } from "../services/index.ts"
import { RequestUtil } from "../utils/index.ts"

/** HTTP layer for `/analytics`: counts over the rollup or the raw log. */
export class AnalyticsController {
  /**
   * @param analyticsService - Rollup and raw-log reads.
   */
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly links: LinkService,
  ) {}

  /**
   * GET /analytics/summary
   * Total, human, bot and orphan visit counts for a scope.
   *
   * @param c - Hono request context; accepts the `analyticsSummaryQuerySchema` query params.
   * @returns JSON `{ visits, human, bot, orphans }`.
   * @throws {HttpError} 400 if the query does not validate.
   */
  @Log("analyticsController.summary")
  summary = async (c: Context) => {
    const q = await RequestUtil.parse(c, "query", analyticsSummaryQuerySchema)
    authorize(c.var.principal, "read", "Analytics")
    for (const id of q.link_id) {
      const link = await this.links.load(id)
      authorize(c.var.principal, "read", PermissionUtil.subjectForType(link.type))
    }
    return c.json(
      await this.analyticsService.summary(q, PermissionUtil.resourceTypes(c.var.principal)),
    )
  }

  /**
   * GET /analytics/timeseries
   * Human and bot counts per day, week or month, oldest first.
   *
   * @param c - Hono request context; accepts the `analyticsTimeseriesQuerySchema` query params.
   * @returns JSON array of buckets.
   * @throws {HttpError} 400 if the query does not validate.
   */
  @Log("analyticsController.timeseries")
  timeseries = async (c: Context) => {
    const q = await RequestUtil.parse(c, "query", analyticsTimeseriesQuerySchema)
    authorize(c.var.principal, "read", "Analytics")
    for (const id of q.link_id) {
      const link = await this.links.load(id)
      authorize(c.var.principal, "read", PermissionUtil.subjectForType(link.type))
    }
    return c.json(
      await this.analyticsService.timeseries(q, PermissionUtil.resourceTypes(c.var.principal)),
    )
  }

  /**
   * GET /analytics/breakdown
   * Human and bot counts grouped by one dimension, busiest first.
   *
   * @param c - Hono request context; accepts the `analyticsBreakdownQuerySchema` query params.
   * @returns JSON array of buckets.
   * @throws {HttpError} 400 if the query does not validate.
   */
  @Log("analyticsController.breakdown")
  breakdown = async (c: Context) => {
    const q = await RequestUtil.parse(c, "query", analyticsBreakdownQuerySchema)
    authorize(c.var.principal, "read", "Analytics")
    for (const id of q.link_id) {
      const link = await this.links.load(id)
      authorize(c.var.principal, "read", PermissionUtil.subjectForType(link.type))
    }
    return c.json(
      await this.analyticsService.breakdown(q, PermissionUtil.resourceTypes(c.var.principal)),
    )
  }
}
