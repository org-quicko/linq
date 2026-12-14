import type { LinkTreePage, LinkTreeSectionLayout } from "../types/index.ts"

/** An Item as the page draws it. */
type PageItem = { label: string; url: string; icon?: string | null; image?: string | null }

/** A Group: its Heading, and the Links in it. */
type PageGroup = {
  text: string
  collapsible: boolean
  layout: LinkTreeSectionLayout
  /** Its fragment id; empty for a Group with no name, which has no anchor. */
  id: string
  items: PageItem[]
}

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

    // The flat list written out in order: a Link at depth 1 sits in the Group
    // above it, one at 0 on the top level (`placeItems`), so Links and Groups
    // interleave. Anchors come from every Heading, shown or not, so dropping an
    // empty Group never renames the ones after it.
    const headings = page.items.flatMap((entry) => ("heading" in entry ? [entry] : []))
    const anchors = LinkTreeUtil.sectionAnchors(headings.map((heading) => heading.heading))
    const placed = LinkTreeUtil.placeItems(
      page.items.map((entry) => ("heading" in entry ? { heading: true } : { depth: entry.depth })),
    )
    const order: (PageItem | PageGroup)[] = []
    let group: PageGroup | undefined
    let h = 0
    page.items.forEach((entry, n) => {
      if ("heading" in entry) {
        // Pages cached before Groups had layouts, or while Folders and icons
        // rows existed, draw those as lists.
        const layout =
          entry.layout === "grid" || entry.layout === "carousel" ? entry.layout : "list"
        const text = entry.heading.trim()
        group = { text, collapsible: entry.collapsible, layout, id: anchors[h++], items: [] }
        order.push(group)
      } else if (placed[n].depth && group) group.items.push(entry)
      else order.push(entry)
    })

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

    // The stagger index: the header is 0, then every Heading and Item in page order.
    let i = 1
    // A grid or carousel whose Links have pictures draws each as a tile with
    // its picture above the label. In a list, only a Link with a preview image
    // does, its picture held to a banner's height; the rest stay text buttons.
    const list = (items: PageItem[], layout: LinkTreeSectionLayout = "list") => {
      const media = layout !== "list" && items.some((item) => item.image || item.icon)
      return `<ul${layout === "list" ? "" : ` class="${layout}"`}>${items
        .map(
          (item) =>
            `<li style="--i:${++i}">${
              media || (layout === "list" && item.image)
                ? `<a class="item media" href="${e(item.url)}"><span class="thumbs" aria-hidden="true">${tile(item)}</span><span>${e(item.label)}</span></a>`
                : `<a class="item" href="${e(item.url)}">${e(item.label)}</a>`
            }</li>`,
        )
        .join("")}</ul>`
    }
    // A run of top-level Links draws as one list; each Group on its own, with
    // its name above it when it has one.
    let home = ""
    let run: PageItem[] = []
    const flush = () => {
      if (run.length) home += list(run)
      run = []
    }
    for (const entry of order) {
      if (!("items" in entry)) {
        run.push(entry)
        continue
      }
      flush()
      if (!entry.items.length) continue
      const { text, collapsible, layout, id, items } = entry
      // <details> folds the Group with no script, which the page's CSP forbids anyway.
      // The anchor sits on the summary, inside <details>, so browsers that reveal a
      // fragment's ancestors open a folded Group when its link is followed. A
      // Group with no name has nothing to fold under, so it never folds.
      home += !text
        ? `<section class="section">${list(items, layout)}</section>`
        : collapsible
          ? `<details class="section"><summary id="${id}" style="--i:${++i}">${e(text)}</summary>${list(items, layout)}</details>`
          : `<section class="section"><h2 id="${id}" style="--i:${++i}">${e(text)}</h2>${list(items, layout)}</section>`
    }
    flush()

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
      `</header>` +
      home +
      `</div></main></body></html>`
    )
  }

  /**
   * The fragment id of each Group, in Heading order: the Heading's text
   * lowercased, accents dropped, everything else between words turned into
   * hyphens, then numbered on repeats (`links`, `links-2`). The page and the
   * editor's "Copy group link" both use it, so the two always agree.
   *
   * @param headings - Every Heading's text, in page order.
   * @returns One id per Heading, unique on the page; empty for a Heading with
   *   no text, which has no anchor.
   */
  static sectionAnchors(headings: string[]): string[] {
    const seen = new Map<string, number>()
    return headings.map((text) => {
      if (!text.trim()) return ""
      const base =
        text
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "group"
      const count = (seen.get(base) ?? 0) + 1
      seen.set(base, count)
      return count === 1 ? base : `${base}-${count}`
    })
  }

  /**
   * Where each entry sits. A Heading always starts a Group at the top level
   * (depth 0). A Link sits in the Group above it (depth 1) or at the top level
   * (0), even after a Group, so Links and Groups interleave. A Link with no
   * depth (pages cached, or clients written, before Links had one) joins the
   * Group above it, as Links always used to. `depth` is the entry's own,
   * lowered to `max` when it asks for more; the page and the editor use it,
   * and the server refuses a list where any entry asks for more than its `max`.
   *
   * @param entries - Every entry in page order: a Heading, or a Link's depth.
   * @returns For each entry, its depth and the deepest it could go.
   */
  static placeItems(
    entries: ({ heading: true; depth?: number } | { heading?: undefined; depth?: number })[],
  ): { depth: number; max: number }[] {
    // Whether a Group is open above: a Link at depth 0 closes it.
    let open = false
    return entries.map(({ heading, depth }) => {
      if (heading) {
        open = true
        return { depth: 0, max: 0 }
      }
      const max = open ? 1 : 0
      const placed = Math.min(Math.max(depth ?? max, 0), max)
      if (!placed) open = false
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

  /** Relative luminance, per WCAG 2. */
  private static luminance(hex: string): number {
    const channel = (offset: number) => {
      const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  }

  /**
   * The page fills the width it has, up to 1200px: grid Groups add columns
   * as space allows, and the side gutter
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
}
section.section{display:flex;flex-direction:column;gap:12px}
.section h2,.section summary{padding:0 4px;color:var(--muted);font-size:14px;font-weight:600}
.section summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;border-radius:10px;list-style:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
.section summary::-webkit-details-marker{display:none}
.section summary::after{content:"";flex:none;width:7px;height:7px;margin-right:4px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:translateY(-2px) rotate(45deg);transition:transform 200ms var(--ease)}
details[open]>summary::after{transform:translateY(2px) rotate(-135deg)}
.section summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
details.section>ul{margin-top:8px}
ul.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
@property --fade-l{syntax:"<length>";inherits:false;initial-value:0px}
@property --fade-r{syntax:"<length>";inherits:false;initial-value:0px}
ul.carousel{flex-direction:row;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding-inline:var(--gutter);margin-inline:calc(-1 * var(--gutter));padding:2px var(--gutter) 6px;scrollbar-width:none;overscroll-behavior-x:contain;mask-image:linear-gradient(to right,transparent,#000 var(--fade-l),#000 calc(100% - var(--fade-r)),transparent)}
ul.carousel::-webkit-scrollbar{display:none}
ul.carousel>li{flex:1 0 min(72%,280px);scroll-snap-align:start}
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
.thumbs{display:grid}
.thumb{display:grid;place-items:center;aspect-ratio:16/10;border-radius:8px;background:color-mix(in oklab,var(--accent) 12%,var(--card));color:color-mix(in oklab,var(--accent) 70%,var(--fg));font-weight:600;overflow:hidden}
.thumb.icon,.thumb.cover{background-position:center;background-repeat:no-repeat;background-size:28px}
.thumb.cover{background-size:cover}
.thumb.cover.over-icon{background-size:cover,28px}
.media .thumb{aspect-ratio:16/9}
.media .thumb.icon{background-size:36px}
.item.media{flex-direction:column;align-items:stretch;justify-content:flex-start;gap:10px;padding:8px 8px 12px}
.item.media .thumb{background-color:color-mix(in oklab,var(--card) 82%,transparent)}
ul:not([class]) .media .thumb{max-height:240px;aspect-ratio:auto;height:clamp(140px,30vw,240px)}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
[data-animate] header,[data-animate] li,[data-animate] .section h2,[data-animate] .section summary{animation:rise 400ms var(--ease) both;animation-delay:calc(min(var(--i),10) * 40ms)}
@media (prefers-reduced-motion:reduce){[data-animate] header,[data-animate] li,[data-animate] .section h2,[data-animate] .section summary{animation:none}.item{transition:background-color 150ms ease,border-color 150ms ease}.item:active{transform:none}.section summary::after{transition:none}}
`
    .trim()
    .replace(/\n/g, "")
}
