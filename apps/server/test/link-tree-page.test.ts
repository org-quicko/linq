import { describe, expect, test } from "bun:test"
import { LINK_TREE_ACCENTS, type LinkTreePage, LinkTreeUtil } from "@linq/shared"

const PAGE: LinkTreePage = {
  title: "Ada",
  description: null,
  image_url: null,
  appearance: "auto",
  accent: "#2563eb",
  button_style: "filled",
  items: [{ label: "Blog", url: "/blog" }],
}

describe("LinkTreeUtil.renderPage", () => {
  test("is one script-free document with the settings on the root element", () => {
    const html = LinkTreeUtil.renderPage(PAGE)
    expect(html.startsWith("<!doctype html>")).toBe(true)
    expect(html).not.toContain("<script")
    expect(html).toContain('data-appearance="auto"')
    expect(html).toContain('data-style="filled"')
    expect(html).toContain("--accent:#2563eb;--on-accent:#ffffff")
  })

  test("plays the entrance only when asked", () => {
    const root = (html: string) => html.slice(0, html.indexOf("<head>"))
    expect(root(LinkTreeUtil.renderPage(PAGE))).not.toContain("data-animate")
    expect(root(LinkTreeUtil.renderPage(PAGE, { animate: true }))).toContain("data-animate")
  })

  test("shows a monogram without an image, and the image when there is one", () => {
    expect(LinkTreeUtil.renderPage(PAGE)).toContain('class="avatar monogram" aria-hidden="true">A<')
    const withImage = LinkTreeUtil.renderPage({ ...PAGE, image_url: "https://x.test/a.png" })
    expect(withImage).toContain('<img class="avatar" src="https://x.test/a.png"')
    expect(withImage).toContain('<meta property="og:image" content="https://x.test/a.png">')
  })

  test("omits the list when there are no Items", () => {
    expect(LinkTreeUtil.renderPage({ ...PAGE, items: [] })).not.toContain("<ul>")
  })

  test("falls back to the default accent rather than injecting an invalid one", () => {
    const html = LinkTreeUtil.renderPage({ ...PAGE, accent: "red;}body{display:none" })
    expect(html).toContain("--accent:#171717")
    // The injected rule, not the page's own CSS, which hides the <details> marker.
    expect(html).not.toContain("body{display:none")
  })

  test("escapes text and attributes", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      title: `<b>"Ada"</b>`,
      items: [{ label: "<i>x</i>", url: `/a" onclick="x` }],
    })
    expect(html).toContain("&lt;b&gt;&quot;Ada&quot;&lt;/b&gt;")
    expect(html).toContain('href="/a&quot; onclick=&quot;x"')
  })
})

describe("LinkTreeUtil contrast", () => {
  test("picks white on dark accents and near-black on light ones", () => {
    expect(LinkTreeUtil.contrastText("#171717")).toBe("#ffffff")
    expect(LinkTreeUtil.contrastText("#fde047")).toBe("#0a0a0a")
  })

  test("every curated accent carries its text at WCAG AA or better", () => {
    for (const accent of LINK_TREE_ACCENTS) {
      const ratio = LinkTreeUtil.contrastRatio(accent, LinkTreeUtil.contrastText(accent))
      expect(ratio).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe("Section layouts and anchors", () => {
  const blog = { label: "Blog", url: "/blog" }

  test("a Section draws its Items as a grid or carousel when asked, and a plain list otherwise", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        { heading: "Plain", collapsible: false, layout: "list" },
        blog,
        { heading: "Tiles", collapsible: false, layout: "grid" },
        blog,
        { heading: "Swipe", collapsible: true, layout: "carousel" },
        blog,
      ],
    })
    expect(html).toMatch(/>Plain<\/h2><ul><li/)
    expect(html).toMatch(/>Tiles<\/h2><ul class="grid">/)
    expect(html).toMatch(/>Swipe<\/summary><ul class="carousel">/)
  })

  test("a Heading cached before layouts existed renders as a list", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      // The shape a page cached before Section layouts carries.
      items: [{ heading: "Old", collapsible: false } as never, blog],
    })
    expect(html).toMatch(/>Old<\/h2><ul><li/)
  })

  test("each Section's anchor is its Heading as a slug, numbered on repeats", () => {
    expect(
      LinkTreeUtil.sectionAnchors(["Socials", "Café & Bar", "Socials", "!!!", "  Shop  Now "]),
    ).toEqual(["socials", "cafe-bar", "socials-2", "section", "shop-now"])
  })

  test("the anchor sits on the heading, inside <details> for a collapsible Section", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        { heading: "Writing", collapsible: true, layout: "list" },
        blog,
        { heading: "Empty", collapsible: false, layout: "list" },
        { heading: "Shop", collapsible: false, layout: "list" },
        blog,
      ],
    })
    expect(html).toContain('<details class="section"><summary id="writing"')
    // An empty Section is dropped but keeps its place, so later anchors never shift.
    expect(html).not.toContain('id="empty"')
    expect(html).toContain('<h2 id="shop"')
  })
})
