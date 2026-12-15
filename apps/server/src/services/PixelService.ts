import type { Cache, Link, PixelCreateInput } from "@linq/shared"
import type { Db } from "../db/index.ts"
import { Log } from "../libs/index.ts"
import { CacheKeyUtil } from "../utils/index.ts"
import { LinkService } from "./LinkService.ts"

/** Pixels share Link addresses and lifecycle, with no destination metadata. */
export class PixelService {
  constructor(
    private readonly db: Db,
    private readonly cache: Cache,
    private readonly links: LinkService,
  ) {}

  /** Creates a pixel on an active domain, reserving its immutable slug. */
  @Log("pixel.create", { in: (input: PixelCreateInput) => ({ domain_id: input.domain_id }) })
  async create(input: PixelCreateInput): Promise<Link> {
    this.links.assertSlugAllowed(input.slug)
    const row = await this.db.transaction().execute(async (tx) => {
      const pixel = await this.links.insertRow(tx, input.domain_id, input.slug, (slug) => ({
        domain_id: input.domain_id,
        slug,
        type: "pixel",
        destination: null,
        name: input.name,
        description: input.description ?? null,
        icon_url: null,
        thumbnail_url: null,
        forward_query_params: false,
        preset_params: {},
        listed: false,
        expires_at: input.expires_at ? new Date(input.expires_at) : null,
      }))
      await LinkService.setTags(tx, pixel.id, input.tags)
      return pixel
    })
    await this.cache.del(...CacheKeyUtil.linkKeys(row.domain_id, row.slug))
    return this.links.get(row.id)
  }
}
