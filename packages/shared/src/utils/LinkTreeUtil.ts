import { LINK_TREE_MAX_HEADING_DEPTH } from "../constants/index.ts"
import type { LinkTreePage, LinkTreeSectionLayout } from "../types/index.ts"

/** An Item as the page draws it. */
type PageItem = { label: string; url: string; icon?: string | null; image?: string | null }

/** A Section, or the top of the page, with what is in it. */
type PageNode = {
  heading?: { text: string; collapsible: boolean; layout: LinkTreeSectionLayout; id: string }
  items: PageItem[]
  children: PageNode[]
  /** Its Links and Sections in page order, which may interleave. */
  order: (PageItem | PageNode)[]
  /** Items here and in every Section nested below; an empty one is left off the page. */
  count: number
}

const isNode = (entry: PageItem | PageNode): entry is PageNode => "order" in entry

/**
 * The Link Tree page, as one self-contained HTML document: no script, no
 * external stylesheet or font, so the redirect host serves it in one response
 * and a strict CSP holds. The server renders it for visitors and the Client UI
 * renders the same string into its preview, so the two can never drift.
 */
export class LinkTreeUtil {
  /**
   * Renders a Link Tree page.
   *
   * @param page - What the page shows.
   * @param options - `url` is the page's own absolute address, for Open Graph;
   *   `animate` plays the one-time entrance (off in the editor preview, which
   *   re-renders on every keystroke).
   * @returns A complete HTML document.
   */
  static renderPage(page: LinkTreePage, options: { url?: string; animate?: boolean } = {}): string {
    const e = LinkTreeUtil.escape
    const title = e(page.title)
    const description = page.description ? e(page.description) : ""
    const accent = LinkTreeUtil.isHex(page.accent) ? page.accent.toLowerCase() : "#171717"
    const onAccent = LinkTreeUtil.contrastText(accent)
    const monogram = e(Array.from(page.title.trim())[0]?.toUpperCase() ?? "")

    const avatar = page.image_url
      ? `<img class="avatar" src="${e(page.image_url)}" alt="" width="88" height="88">`
      : `<div class="avatar monogram" aria-hidden="true">${monogram}</div>`

    // The flat list is a tree written out in order: each entry's depth says
    // which Section it sits in (`placeItems`), so Links and Sections can
    // interleave at any level. Anchors come from every Heading, shown or not,
    // so dropping an empty Section never renames the ones after it.
    const headings = page.items.flatMap((entry) => ("heading" in entry ? [entry] : []))
    const anchors = LinkTreeUtil.sectionAnchors(headings.map((heading) => heading.heading))
    const placed = LinkTreeUtil.placeItems(
      // Pages cached before Section layouts, Folders or Link depths carry none.
      page.items.map((entry) =>
        "heading" in entry
          ? { layout: entry.layout ?? "list", depth: entry.depth ?? 0 }
          : { depth: entry.depth },
      ),
    )
    const root: PageNode = { items: [], children: [], order: [], count: 0 }
    // path[d] holds the Section an entry at depth d sits in; path[0] is the top.
    const path = [root]
    let h = 0
    page.items.forEach((entry, n) => {
      path.length = placed[n].depth + 1
      const parent = path[placed[n].depth]
      if (!("heading" in entry)) {
        parent.items.push(entry)
        parent.order.push(entry)
        return
      }
      const node: PageNode = {
        heading: {
          text: entry.heading,
          collapsible: entry.collapsible,
          layout: entry.layout ?? "list",
          id: anchors[h++],
        },
        items: [],
        children: [],
        order: [],
        count: 0,
      }
      parent.children.push(node)
      parent.order.push(node)
      path.push(node)
    })
    LinkTreeUtil.countItems(root)

    const initial = (text: string) => e(Array.from(text.trim())[0]?.toUpperCase() ?? "")
    // A tile shows the Item's preview image, else its favicon, else its initial.
    // Both pictures are CSS backgrounds, not <img>s: one that fails to load
    // leaves a plain tile, where an <img> would show the broken-image icon,
    // and the page has no script to swap it out. The favicon sits under the
    // preview image, so it shows when only the image fails.
    const tile = (item: PageItem) => {
      const layers = [item.image, item.icon].filter((url): url is string => Boolean(url))
      if (!layers.length) return `<span class="thumb">${initial(item.label)}</span>`
      const kind = item.image ? (item.icon ? "cover over-icon" : "cover") : "icon"
      const urls = layers.map((url) => `url(${LinkTreeUtil.cssString(url)})`).join(",")
      return `<span class="thumb ${kind}" style="background-image:${e(urls)}"></span>`
    }

    // The stagger index: the header is 0, then every Heading and Item in page
    // order. Each Folder's view starts again from 0, since it opens on its own.
    let i = 1
    // A grid or carousel whose Links have pictures draws each as a tile with
    // its picture above the label; a list, or a Section with none, stays text.
    const list = (items: PageItem[], layout: LinkTreeSectionLayout = "list") => {
      const media = layout !== "list" && items.some((item) => item.image || item.icon)
      return `<ul${layout === "list" ? "" : ` class="${layout}"`}>${items
        .map(
          (item) =>
            `<li style="--i:${++i}">${
              media
                ? `<a class="item media" href="${e(item.url)}"><span class="thumbs" aria-hidden="true">${tile(item)}</span><span>${e(item.label)}</span></a>`
                : `<a class="item" href="${e(item.url)}">${e(item.label)}</a>`
            }</li>`,
        )
        .join("")}</ul>`
    }
    const folderTile = `<span class="thumb">${LinkTreeUtil.FOLDER_ICON}</span>`
    // A Folder's card previews its first three entries, as Figma's do, with
    // dashed slots for the ones it lacks. Its link targets the Folder's view.
    const folderCard = (node: PageNode, text: string, id: string) => {
      const tiles = node.order
        .flatMap((entry) =>
          !isNode(entry)
            ? [tile(entry)]
            : entry.count === 0
              ? []
              : entry.heading?.layout === "folder"
                ? [folderTile]
                : entry.items.map(tile),
        )
        .slice(0, 3)
      while (tiles.length < 3) tiles.push(`<span class="thumb empty"></span>`)
      const count = `${node.count} ${node.count === 1 ? "link" : "links"}`
      return `<li style="--i:${++i}"><a class="folder" href="#${id}" target="_self"><span class="thumbs" aria-hidden="true">${tiles.join("")}</span><span class="meta">${LinkTreeUtil.FOLDER_ICON}<span><strong>${e(text)}</strong><small>${count}</small></span></span></a></li>`
    }
    // A level's entries in order: a run of Links draws as one list (buttons on
    // the page, cards in a Folder's view), a run of Folders as one grid of
    // cards, and any other Section on its own.
    const blocks = (order: (PageItem | PageNode)[], links: (items: PageItem[]) => string) => {
      let html = ""
      let run: PageItem[] = []
      let folders: string[] = []
      const flush = () => {
        if (run.length) html += links(run)
        if (folders.length) html += `<ul class="folders">${folders.join("")}</ul>`
        run = []
        folders = []
      }
      for (const entry of order) {
        if (!isNode(entry)) {
          if (folders.length) flush()
          run.push(entry)
          continue
        }
        if (entry.count === 0 || !entry.heading) continue
        const { text, collapsible, layout, id } = entry.heading
        if (layout === "folder") {
          if (run.length) flush()
          folders.push(folderCard(entry, text, id))
          continue
        }
        flush()
        if (layout === "icons") {
          html += icons(entry, text, id)
          continue
        }
        // <details> folds the Section with no script, which the page's CSP forbids anyway.
        // The anchor sits on the summary, inside <details>, so browsers that reveal a
        // fragment's ancestors open a folded Section when its link is followed.
        html += collapsible
          ? `<details class="section"><summary id="${id}" style="--i:${++i}">${e(text)}</summary>${list(entry.items, layout)}</details>`
          : `<section class="section"><h2 id="${id}" style="--i:${++i}">${e(text)}</h2>${list(entry.items, layout)}</section>`
      }
      flush()
      return html
    }
    // An icons Section draws its Links as a row of round icons: each Link's
    // favicon, else its initial, named by its label. The Heading names the
    // row for screen readers rather than showing. A top-level one sits in the
    // header, under the description, wherever it is in the list.
    const icons = (node: PageNode, text: string, id: string) =>
      `<nav class="icons" id="${id}" aria-label="${e(text)}"><ul>${node.items
        .map(
          (item) =>
            `<li><a href="${e(item.url)}" aria-label="${e(item.label)}" title="${e(item.label)}">${
              item.icon
                ? `<span class="glyph" style="background-image:${e(`url(${LinkTreeUtil.cssString(item.icon)})`)}"></span>`
                : initial(item.label)
            }</a></li>`,
        )
        .join("")}</ul></nav>`
    const top = root.children.filter((node) => node.count > 0 && node.heading?.layout === "icons")
    const socials = top
      .map((node) => icons(node, node.heading?.text ?? "", node.heading?.id ?? ""))
      .join("")
    const home = blocks(
      root.order.filter((entry) => !isNode(entry) || !top.includes(entry)),
      (items) => list(items),
    )
    const cards = (items: PageItem[]) =>
      `<ul class="cards">${items
        .map(
          (item) =>
            `<li style="--i:${++i}"><a class="card" href="${e(item.url)}"><span class="thumbs" aria-hidden="true">${tile(item)}</span><span class="card-label">${e(item.label)}</span></a></li>`,
        )
        .join("")}</ul>`

    // Every Folder, at any depth, gets a view of its own, shown by CSS :target
    // when its anchor is in the address, so opening one needs no script.
    // Breadcrumbs lead back up; the page title's link (#) clears the fragment.
    const views: string[] = []
    const crumb = (text: string, id: string) => `<a href="#${id}" target="_self">${text}</a>`
    const separator = `<span aria-hidden="true">/</span>`
    const addViews = (nodes: PageNode[], trail: string[]) => {
      for (const node of nodes) {
        if (node.count === 0 || node.heading?.layout !== "folder") continue
        const { text, id } = node.heading
        i = 0
        const crumbs = [...trail, `<span aria-current="page">${e(text)}</span>`].join(separator)
        views.push(
          `<section class="folder-view" id="${id}"><nav class="crumbs" aria-label="Breadcrumb">${crumbs}</nav><h2 class="folder-title">${e(text)}</h2>${blocks(node.order, cards)}</section>`,
        )
        addViews(node.children, [...trail, crumb(e(text), id)])
      }
    }
    addViews(root.children, [crumb(title, "")])

    const meta = [
      `<meta property="og:type" content="profile">`,
      `<meta property="og:title" content="${title}">`,
      description ? `<meta name="description" content="${description}">` : "",
      description ? `<meta property="og:description" content="${description}">` : "",
      page.image_url ? `<meta property="og:image" content="${e(page.image_url)}">` : "",
      options.url ? `<meta property="og:url" content="${e(options.url)}">` : "",
      `<meta name="twitter:card" content="summary">`,
    ].join("")

    return (
      `<!doctype html><html lang="en" data-appearance="${page.appearance}" data-style="${page.button_style}"${options.animate ? " data-animate" : ""}>` +
      `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<title>${title}</title>${meta}` +
      `<style>:root{--accent:${accent};--on-accent:${onAccent}}${LinkTreeUtil.CSS}</style></head>` +
      `<body><main><div class="home"><header style="--i:0">${avatar}<h1>${title}</h1>` +
      (description ? `<p>${description}</p>` : "") +
      socials +
      `</header>` +
      home +
      `</div>${views.join("")}</main></body></html>`
    )
  }

  /**
   * The fragment id of each Section, in Heading order: the Heading's text
   * lowercased, accents dropped, everything else between words turned into
   * hyphens, then numbered on repeats (`links`, `links-2`). The page and the
   * editor's "Copy section link" both use it, so the two always agree.
   *
   * @param headings - Every Heading's text, in page order.
   * @returns One id per Heading, unique on the page.
   */
  static sectionAnchors(headings: string[]): string[] {
    const seen = new Map<string, number>()
    return headings.map((text) => {
      const base =
        text
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "section"
      const count = (seen.get(base) ?? 0) + 1
      seen.set(base, count)
      return count === 1 ? base : `${base}-${count}`
    })
  }

  /**
   * Where each entry sits. A Heading nests only inside the Folder just above
   * it, never inside a list, grid, carousel or icons Section, and no deeper
   * than `LINK_TREE_MAX_HEADING_DEPTH`. A Link sits in any Section still open
   * above it, or at the top level (depth 0); placing it at a level closes the
   * Sections deeper than that, so Links and Sections interleave at any level.
   * A Link with no depth (pages cached, or clients written, before Links had
   * one) joins the innermost open Section, as Links always used to. `depth` is
   * the entry's own, lowered to `max` when it asks for more; the page and the
   * editor use it, and the server refuses a list where any entry asks for more
   * than its `max`.
   *
   * @param entries - Every entry in page order: a Heading's layout and depth,
   *   or a Link's depth.
   * @returns For each entry, its depth and the deepest it could go.
   */
  static placeItems(
    entries: (
      | { layout: LinkTreeSectionLayout; depth: number }
      | { layout?: undefined; depth?: number }
    )[],
  ): { depth: number; max: number }[] {
    // folders[d]: whether the open Heading at depth d is a Folder.
    const folders: boolean[] = []
    return entries.map(({ layout, depth }) => {
      if (layout === undefined) {
        const max = folders.length
        const placed = Math.min(Math.max(depth ?? max, 0), max)
        folders.length = placed
        return { depth: placed, max }
      }
      let max = 0
      while (max < folders.length && folders[max] && max < LINK_TREE_MAX_HEADING_DEPTH) max++
      const placed = Math.min(Math.max(depth, 0), max)
      folders.length = placed
      folders.push(layout === "folder")
      return { depth: placed, max }
    })
  }

  /**
   * The text colour that reads best on an accent: near-black or white,
   * whichever has the higher WCAG contrast ratio against it.
   *
   * @param hex - A `#rrggbb` colour.
   * @returns `#0a0a0a` or `#ffffff`.
   */
  static contrastText(hex: string): "#0a0a0a" | "#ffffff" {
    const l = LinkTreeUtil.luminance(hex)
    const onBlack = (l + 0.05) / (LinkTreeUtil.luminance("#0a0a0a") + 0.05)
    const onWhite = 1.05 / (l + 0.05)
    return onBlack >= onWhite ? "#0a0a0a" : "#ffffff"
  }

  /**
   * The WCAG contrast ratio between two colours, from 1 to 21.
   *
   * @param a - A `#rrggbb` colour.
   * @param b - Another `#rrggbb` colour.
   * @returns The ratio; 4.5 is the floor for body text.
   */
  static contrastRatio(a: string, b: string): number {
    const [hi, lo] = [LinkTreeUtil.luminance(a), LinkTreeUtil.luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  /** Escapes text for an HTML text node or a double-quoted attribute. */
  private static escape(text: string): string {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  }

  private static isHex(value: string): boolean {
    return /^#[0-9a-fA-F]{6}$/.test(value)
  }

  /** Quotes text as a CSS string, escaping what could end it early. */
  private static cssString(text: string): string {
    return `"${text.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`
  }

  /** Sets each Section's `count` from its own Items and the Sections nested in it. */
  private static countItems(node: PageNode): number {
    node.count = node.items.length
    for (const child of node.children) node.count += LinkTreeUtil.countItems(child)
    return node.count
  }

  /** A folder glyph, inline so the page still fetches nothing. */
  private static readonly FOLDER_ICON =
    `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.4c.4 0 .8.16 1.06.44L11.5 7h8A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>`

  /** Relative luminance, per WCAG 2. */
  private static luminance(hex: string): number {
    const channel = (offset: number) => {
      const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  }

  /**
   * The page fills the width it has, up to 1200px: grid Sections, Folder
   * cards and link cards add columns as space allows, and the side gutter
   * grows with the viewport. Neutral surfaces in both schemes, with the
   * accent confined to the avatar and the Items. Motion: Items press to 0.97 and ease back (160ms, strong
   * ease-out); the entrance rises 8px with a short stagger, only on the live
   * page, and never under reduced motion. Hover is gated to fine pointers so a
   * tap never leaves a stuck hover state.
   *
   * A carousel swipes on touch. With a mouse, which can't swipe, it shows
   * ‹ › buttons where `::scroll-button` exists (Chrome 135+), and a thin
   * scrollbar elsewhere. Its edges fade while there is more to scroll, where
   * scroll-driven animations exist. All of it is CSS: the page runs no script.
   */
  private static readonly CSS = `
:root{--bg:#fafafa;--fg:#0a0a0a;--muted:#525252;--card:#ffffff;--line:#e5e5e5;--ease:cubic-bezier(.23,1,.32,1);--gutter:clamp(20px,4vw,48px);color-scheme:light}
:root[data-appearance=dark]{--bg:#0a0a0a;--fg:#fafafa;--muted:#a3a3a3;--card:#171717;--line:#262626;color-scheme:dark}
@media (prefers-color-scheme:dark){:root[data-appearance=auto]{--bg:#0a0a0a;--fg:#fafafa;--muted:#a3a3a3;--card:#171717;--line:#262626;color-scheme:dark}}
*{box-sizing:border-box;margin:0;padding:0}
html{background:var(--bg);color:var(--fg);-webkit-text-size-adjust:100%}
body{font:400 15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
main{display:flex;flex-direction:column;gap:32px;width:100%;max-width:1200px;min-height:100dvh;margin:0 auto;padding:64px var(--gutter) 48px}
header{display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center}
.avatar{width:88px;height:88px;border-radius:50%;object-fit:cover;background:var(--line)}
.monogram{display:grid;place-items:center;background:var(--accent);color:var(--on-accent);font-size:34px;font-weight:600}
h1{margin-top:4px;font-size:20px;font-weight:600;line-height:1.3;letter-spacing:-.01em;text-wrap:balance}
header p{max-width:36ch;color:var(--muted);text-wrap:pretty}
.icons ul{flex-direction:row;flex-wrap:wrap;gap:8px}
header .icons{margin-top:4px}
header .icons ul{justify-content:center}
.icons a{display:grid;place-items:center;width:44px;height:44px;border:1px solid var(--line);border-radius:50%;background:var(--card);color:var(--fg);font-weight:600;text-decoration:none;-webkit-tap-highlight-color:transparent;transition:transform 160ms var(--ease),border-color 150ms ease}
.icons a:active{transform:scale(.97)}
.icons a:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.glyph{width:22px;height:22px;background:center/contain no-repeat}
ul{display:flex;flex-direction:column;gap:12px;list-style:none}
.item{display:flex;align-items:center;justify-content:center;min-height:52px;padding:14px 20px;border:1.5px solid transparent;border-radius:14px;font-weight:500;text-align:center;text-decoration:none;overflow-wrap:anywhere;-webkit-tap-highlight-color:transparent;transition:transform 160ms var(--ease),background-color 150ms ease,border-color 150ms ease}
[data-style=filled] .item{background:var(--accent);color:var(--on-accent)}
[data-style=outline] .item{border-color:var(--accent);color:var(--fg)}
[data-style=soft] .item{background:color-mix(in oklab,var(--accent) 14%,var(--card));color:var(--fg)}
.item:active{transform:scale(.97)}
.item:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
@media (hover:hover) and (pointer:fine){
[data-style=filled] .item:hover{background:color-mix(in oklab,var(--accent) 88%,var(--fg))}
[data-style=outline] .item:hover{background:color-mix(in oklab,var(--accent) 8%,transparent)}
[data-style=soft] .item:hover{background:color-mix(in oklab,var(--accent) 22%,var(--card))}
.folder:hover,.card:hover,.icons a:hover{border-color:color-mix(in oklab,var(--accent) 45%,var(--line))}
.crumbs a:hover{color:var(--fg)}}
section.section{display:flex;flex-direction:column;gap:12px}
.section h2,.section summary{padding:0 4px;color:var(--muted);font-size:14px;font-weight:600}
.section summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;border-radius:10px;list-style:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
.section summary::-webkit-details-marker{display:none}
.section summary::after{content:"";flex:none;width:7px;height:7px;margin-right:4px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:translateY(-2px) rotate(45deg);transition:transform 200ms var(--ease)}
details[open]>summary::after{transform:translateY(2px) rotate(-135deg)}
.section summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
details.section>ul{margin-top:8px}
ul.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}
@property --fade-l{syntax:"<length>";inherits:false;initial-value:0px}
@property --fade-r{syntax:"<length>";inherits:false;initial-value:0px}
ul.carousel{flex-direction:row;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding-inline:var(--gutter);margin-inline:calc(-1 * var(--gutter));padding:2px var(--gutter) 6px;scrollbar-width:none;overscroll-behavior-x:contain;mask-image:linear-gradient(to right,transparent,#000 var(--fade-l),#000 calc(100% - var(--fade-r)),transparent)}
ul.carousel::-webkit-scrollbar{display:none}
ul.carousel>li{flex:0 0 min(72%,280px);scroll-snap-align:start}
@keyframes carousel-edges{from{--fade-l:0px;--fade-r:56px}8%{--fade-l:56px}92%{--fade-r:56px}to{--fade-l:56px;--fade-r:0px}}
@supports (animation-timeline:scroll()){ul.carousel{animation:carousel-edges linear both;animation-timeline:scroll(self inline)}}
@media (hover:hover) and (pointer:fine){
@supports not (selector(::scroll-button(*)) and (anchor-scope:all)){
ul.carousel{padding-bottom:12px;scrollbar-width:thin;scrollbar-color:color-mix(in oklab,var(--fg) 22%,transparent) transparent}
ul.carousel::-webkit-scrollbar{display:block;height:6px}
ul.carousel::-webkit-scrollbar-thumb{border-radius:3px;background:color-mix(in oklab,var(--fg) 22%,transparent)}}
@supports selector(::scroll-button(*)) and (anchor-scope:all){
.section{anchor-scope:--carousel}
ul.carousel{anchor-name:--carousel}
ul.carousel::scroll-button(*){position:absolute;position-anchor:--carousel;top:calc(anchor(center) - 18px);display:grid;place-items:center;width:36px;height:36px;border:1px solid var(--line);border-radius:50%;background:var(--card);color:var(--fg);font-size:20px;line-height:1;box-shadow:0 1px 3px rgb(0 0 0/.12);cursor:pointer;transition:opacity 150ms ease}
ul.carousel::scroll-button(left){content:"\\2039"/"Scroll left";left:calc(anchor(left) + var(--gutter) - 18px)}
ul.carousel::scroll-button(right){content:"\\203A"/"Scroll right";right:calc(anchor(right) + var(--gutter) - 18px)}
ul.carousel::scroll-button(*):disabled{opacity:0;pointer-events:none}
ul.carousel::scroll-button(*):focus-visible{outline:2px solid var(--accent);outline-offset:2px}}}
ul.grid>li,ul.carousel>li{display:flex}
ul.grid .item,ul.carousel .item{flex:1;min-height:88px}
.home{display:flex;flex-direction:column;gap:32px}
.folders,.cards{display:grid;gap:12px;list-style:none}
.folders{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
.cards{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}
.folders>li,.cards>li{display:flex}
.folder,.card{display:flex;flex:1;flex-direction:column;gap:12px;min-width:0;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--card);color:var(--fg);text-decoration:none;-webkit-tap-highlight-color:transparent;transition:transform 160ms var(--ease),border-color 150ms ease}
.folder:active,.card:active{transform:scale(.97)}
.folder:focus-visible,.card:focus-visible,.crumbs a:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.thumbs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.card .thumbs{grid-template-columns:1fr}
.thumb{display:grid;place-items:center;aspect-ratio:16/10;border-radius:8px;background:color-mix(in oklab,var(--accent) 12%,var(--card));color:color-mix(in oklab,var(--accent) 70%,var(--fg));font-weight:600;overflow:hidden}
.thumb.empty{background:none;border:1px dashed var(--line)}
.thumb.icon,.thumb.cover{background-position:center;background-repeat:no-repeat;background-size:28px}
.card .thumb.icon,.media .thumb.icon{background-size:36px}
.thumb.cover{background-size:cover}
.thumb.cover.over-icon{background-size:cover,28px}
.card .thumbs .thumb,.media .thumb{aspect-ratio:16/9}
.item.media{flex-direction:column;align-items:stretch;justify-content:flex-start;gap:10px;padding:8px 8px 12px}
.item.media .thumb{background-color:color-mix(in oklab,var(--card) 82%,transparent)}
.media .thumbs{grid-template-columns:1fr}
.thumb svg{width:36%;height:36%;fill:currentColor;opacity:.6}
.meta{display:flex;align-items:center;gap:10px;min-width:0}
.meta>svg{flex:none;width:20px;height:20px;fill:var(--muted)}
.meta>span{min-width:0}
.meta strong{display:block;overflow:hidden;font-size:14px;font-weight:600;text-overflow:ellipsis;white-space:nowrap}
.meta small{display:block;color:var(--muted);font-size:12px}
.card-label{font-size:14px;font-weight:500;overflow-wrap:anywhere}
.folder-view{display:none;flex-direction:column;gap:24px}
.folder-view:target,.folder-view:has(:target){display:flex}
main:has(.folder-view:target,.folder-view :target)>.home{display:none}
.crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:6px;color:var(--muted);font-size:13px}
.crumbs a{color:inherit;text-decoration:none;border-radius:4px}
.crumbs [aria-current]{color:var(--fg);font-weight:500}
.folder-title{font-size:20px;font-weight:600;line-height:1.3;letter-spacing:-.01em}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
[data-animate] header,[data-animate] li,[data-animate] .section h2,[data-animate] .section summary{animation:rise 400ms var(--ease) both;animation-delay:calc(min(var(--i),10) * 40ms)}
@media (prefers-reduced-motion:reduce){[data-animate] header,[data-animate] li,[data-animate] .section h2,[data-animate] .section summary{animation:none}.item,.folder,.card{transition:background-color 150ms ease,border-color 150ms ease}.item:active,.folder:active,.card:active{transform:none}.section summary::after{transition:none}}
`
    .trim()
    .replace(/\n/g, "")
}
