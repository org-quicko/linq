import type { z } from "zod"
import type {
  LINK_TREE_APPEARANCES,
  LINK_TREE_BUTTON_STYLES,
  LINK_TREE_SECTION_LAYOUTS,
  LINK_TYPES,
} from "../constants/index.ts"
import type {
  linkTreeCreateSchema,
  linkTreeItemInputSchema,
  linkTreePatchSchema,
} from "../schemas/index.ts"
import type { Link } from "./LinkType.ts"

export type LinkType = (typeof LINK_TYPES)[number]
export type LinkTreeAppearance = (typeof LINK_TREE_APPEARANCES)[number]
export type LinkTreeButtonStyle = (typeof LINK_TREE_BUTTON_STYLES)[number]
export type LinkTreeSectionLayout = (typeof LINK_TREE_SECTION_LAYOUTS)[number]

/** How a Link Tree page looks, apart from its title and description. */
export type LinkTreeStyle = {
  image_url: string | null
  appearance: LinkTreeAppearance
  accent: string
  button_style: LinkTreeButtonStyle
}

/**
 * One entry of a tree's ordered list as the API returns it: an Item with the
 * Link it targets, or a Heading that starts a Section.
 */
export type LinkTreeItem = LinkTreeLinkItem | LinkTreeHeading

/** A Heading: it starts a Group, named by its `label`, which may be empty. */
export type LinkTreeHeading = {
  id: string
  type: "heading"
  label: string
  collapsible: boolean
  layout: LinkTreeSectionLayout
}

/** An Item, with the Link it targets. `depth` 1 puts it in the Group above it, 0 at the top level. */
export type LinkTreeLinkItem = {
  id: string
  type: "link"
  label: string
  depth: number
  link: {
    id: string
    slug: string
    short_url: string
    name: string | null
    destination: string | null
    status: "active" | "archived"
    expires_at: string | null
    /** The destination's favicon, drawn on the Item's card when it has no thumbnail. */
    icon_url: string | null
    /** The destination's preview image, drawn on the Item's card. */
    thumbnail_url: string | null
  }
}

/** A Link Tree as the API returns it: the Link, plus its page. */
export type LinkTree = Link & { tree: LinkTreeStyle & { items: LinkTreeItem[] } }

/** A `POST /link-trees` body before defaults are applied, as a client sends it. */
export type LinkTreeCreate = z.input<typeof linkTreeCreateSchema>

/** A validated `POST /link-trees` body, defaults applied. */
export type LinkTreeCreateInput = z.infer<typeof linkTreeCreateSchema>

/** A validated `PATCH /link-trees/:id` body. */
export type LinkTreePatch = z.infer<typeof linkTreePatchSchema>

/** One Item as a client sends it. */
export type LinkTreeItemInput = z.infer<typeof linkTreeItemInputSchema>

/**
 * Everything the public page renders. The server builds it from the database
 * and the editor builds it from its form, so the preview and the live page come
 * from one renderer (`LinkTreeUtil.renderPage`).
 */
export type LinkTreePage = LinkTreeStyle & {
  title: string
  description: string | null
  items: LinkTreePageEntry[]
}

/**
 * One entry of a page: an Item's button, or a Heading that starts a Group.
 * `icon` is absent from pages cached before Items had one, and `image` from
 * those cached before thumbnails: read as none. An Item's `depth` is absent
 * from pages cached before Items had one: read as in the Group above it
 * (`LinkTreeUtil.placeItems`). A Heading's `layout` may be one no longer
 * offered, on a page cached before it was removed: read as `list`.
 */
export type LinkTreePageEntry =
  | { label: string; url: string; icon?: string | null; image?: string | null; depth?: number }
  | { heading: string; collapsible: boolean; layout?: LinkTreeSectionLayout }

/** A `link_trees` row. */
export type LinkTreeRow = LinkTreeStyle & { link_id: string }

/** A `link_tree_items` row. */
export type LinkTreeItemRow = {
  id: string
  tree_id: string
  position: number
  label: string
  /** Null for a Heading. */
  link_id: string | null
  collapsible: boolean
  layout: LinkTreeSectionLayout
  /** An Item's level: 1 in the Group above it, 0 at the top level. Always 0 for a Heading. */
  depth: number
}

/** A `link_tree_items` row joined to the Link it targets (none for a Heading), in `position` order. */
export type LinkTreeItemJoinedRow = {
  id: string
  label: string
  collapsible: boolean
  layout: LinkTreeSectionLayout
  depth: number
} & (
  | {
      link_id: string
      slug: string
      name: string | null
      destination: string | null
      icon_url: string | null
      thumbnail_url: string | null
      status: "active" | "archived"
      expires_at: Date | null
      domain_host: string
    }
  | {
      /** A Heading: no Link, so every joined column is null too. */
      link_id: null
      slug: null
      name: null
      destination: null
      icon_url: null
      thumbnail_url: null
      status: null
      expires_at: null
      domain_host: null
    }
)
