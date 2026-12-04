import type { LinkTreePage, LinkTreeSectionLayout } from "../types/index.ts"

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

    // Each Heading opens a Section that runs to the next one; Items before the
    // first Heading form an untitled group. A Section with no Items left (its
    // Links expired or archived) is dropped, Heading and all.
    type Group = {
      heading?: { text: string; collapsible: boolean; layout: LinkTreeSectionLayout; id: string }
      items: { label: string; url: string }[]
    }
    // Anchors come from every Heading, shown or not, so dropping an empty
    // Section never renames the ones after it.
    const anchors = LinkTreeUtil.sectionAnchors(
      page.items.flatMap((entry) => ("heading" in entry ? [entry.heading] : [])),
    )
    const groups: Group[] = [{ items: [] }]
    for (const entry of page.items) {
      if ("heading" in entry) {
        groups.push({
          heading: {
            text: entry.heading,
            collapsible: entry.collapsible,
            // Pages cached before Section layouts carry none.
            layout: entry.layout ?? "list",
            id: anchors[groups.length - 1],
          },
          items: [],
        })
      } else {
        groups[groups.length - 1].items.push(entry)
      }
    }
    // The stagger index: the header is 0, then every Heading and Item in page order.
    let i = 1
    const list = (items: Group["items"], layout: LinkTreeSectionLayout = "list") =>
      `<ul${layout === "list" ? "" : ` class="${layout}"`}>${items
        .map(
          (item) =>
            `<li style="--i:${++i}"><a class="item" href="${e(item.url)}">${e(item.label)}</a></li>`,
        )
        .join("")}</ul>`
    const body = groups
      .filter((group) => group.items.length > 0)
      .map((group) => {
        if (!group.heading) return list(group.items)
        const { text, collapsible, layout, id } = group.heading
        // <details> folds the Section with no script, which the page's CSP forbids anyway.
        // The anchor sits on the summary, inside <details>, so browsers that reveal a
        // fragment's ancestors open a folded Section when its link is followed.
        return collapsible
          ? `<details class="section"><summary id="${id}" style="--i:${++i}">${e(text)}</summary>${list(group.items, layout)}</details>`
          : `<section class="section"><h2 id="${id}" style="--i:${++i}">${e(text)}</h2>${list(group.items, layout)}</section>`
      })
      .join("")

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
      `<body><main><header style="--i:0">${avatar}<h1>${title}</h1>` +
      (description ? `<p>${description}</p>` : "") +
      `</header>` +
      body +
      `</main></body></html>`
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

  /** Relative luminance, per WCAG 2. */
  private static luminance(hex: string): number {
    const channel = (offset: number) => {
      const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  }

  /**
   * Neutral surfaces in both schemes, with the accent confined to the avatar and
   * the Items. Motion: Items press to 0.97 and ease back (160ms, strong
   * ease-out); the entrance rises 8px with a short stagger, only on the live
   * page, and never under reduced motion. Hover is gated to fine pointers so a
   * tap never leaves a stuck hover state.
   */
  private static readonly CSS = `
:root{--bg:#fafafa;--fg:#0a0a0a;--muted:#525252;--card:#ffffff;--line:#e5e5e5;--ease:cubic-bezier(.23,1,.32,1);color-scheme:light}
:root[data-appearance=dark]{--bg:#0a0a0a;--fg:#fafafa;--muted:#a3a3a3;--card:#171717;--line:#262626;color-scheme:dark}
@media (prefers-color-scheme:dark){:root[data-appearance=auto]{--bg:#0a0a0a;--fg:#fafafa;--muted:#a3a3a3;--card:#171717;--line:#262626;color-scheme:dark}}
*{box-sizing:border-box;margin:0;padding:0}
html{background:var(--bg);color:var(--fg);-webkit-text-size-adjust:100%}
body{font:400 15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
main{display:flex;flex-direction:column;gap:32px;width:100%;max-width:560px;min-height:100dvh;margin:0 auto;padding:64px 20px 48px}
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
[data-style=soft] .item:hover{background:color-mix(in oklab,var(--accent) 22%,var(--card))}}
section.section{display:flex;flex-direction:column;gap:12px}
.section h2,.section summary{padding:0 4px;color:var(--muted);font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.section summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;border-radius:10px;list-style:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
.section summary::-webkit-details-marker{display:none}
.section summary::after{content:"";flex:none;width:7px;height:7px;margin-right:4px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:translateY(-2px) rotate(45deg);transition:transform 200ms var(--ease)}
details[open]>summary::after{transform:translateY(2px) rotate(-135deg)}
.section summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
details.section>ul{margin-top:8px}
ul.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
ul.carousel{flex-direction:row;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding-inline:20px;margin-inline:-20px;padding:2px 20px 6px;scrollbar-width:none;overscroll-behavior-x:contain}
ul.carousel::-webkit-scrollbar{display:none}
ul.carousel>li{flex:0 0 72%;scroll-snap-align:start}
ul.grid>li,ul.carousel>li{display:flex}
ul.grid .item,ul.carousel .item{flex:1;min-height:88px}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
[data-animate] header,[data-animate] li,[data-animate] .section h2,[data-animate] .section summary{animation:rise 400ms var(--ease) both;animation-delay:calc(min(var(--i),10) * 40ms)}
@media (prefers-reduced-motion:reduce){[data-animate] header,[data-animate] li,[data-animate] .section h2,[data-animate] .section summary{animation:none}.item{transition:background-color 150ms ease,border-color 150ms ease}.item:active{transform:none}.section summary::after{transition:none}}
`
    .trim()
    .replace(/\n/g, "")
}
