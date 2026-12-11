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

describe("Group layouts and anchors", () => {
  const blog = { label: "Blog", url: "/blog" }

  test("a Group draws its Items as a grid or carousel when asked, and a plain list otherwise", () => {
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

  test("each Group's anchor is its Heading as a slug, numbered on repeats; an unnamed one has none", () => {
    expect(
      LinkTreeUtil.sectionAnchors(["Socials", "Café & Bar", "Socials", "!!!", "  Shop  Now ", " "]),
    ).toEqual(["socials", "cafe-bar", "socials-2", "group", "shop-now", ""])
  })

  test("the anchor sits on the heading, inside <details> for a collapsible Group", () => {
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
    // An empty Group is dropped but keeps its place, so later anchors never shift.
    expect(html).not.toContain('id="empty"')
    expect(html).toContain('<h2 id="shop"')
  })

  test("an unnamed Group shows its Links with no title, and never folds", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [{ heading: "", collapsible: true, layout: "grid" }, blog],
    })
    expect(html).toContain('<section class="section"><ul class="grid"><li')
    expect(html).not.toContain("<h2")
    expect(html).not.toContain("<summary")
  })

  test("a Folder or icons Group on a cached page draws as a list", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        // The shapes a page cached before Folders and icons were removed carries.
        { heading: "Design", collapsible: false, layout: "folder", depth: 0 } as never,
        { label: "App", url: "/app" },
        { heading: "Specs", collapsible: false, layout: "folder", depth: 1 } as never,
        { label: "Spec", url: "/spec" },
        { heading: "Socials", collapsible: false, layout: "icons" } as never,
        blog,
      ],
    })
    expect(html).toMatch(/>Design<\/h2><ul><li[^>]*><a class="item" href="\/app">/)
    expect(html).toMatch(/>Specs<\/h2><ul><li[^>]*><a class="item" href="\/spec">/)
    expect(html).toMatch(/>Socials<\/h2><ul><li/)
    expect(html).not.toContain("folder")
  })
})

describe("Pictures", () => {
  const link = (label: string, icon: string | null = null) => ({ label, url: `/${label}`, icon })
  const group = (heading: string) => ({ heading, collapsible: false, layout: "grid" as const })

  test("a preview image covers the tile, with the favicon beneath for when it fails", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        group("Videos"),
        {
          label: "Talk",
          url: "/talk",
          icon: "https://y.test/i.ico",
          image: "https://y.test/og.jpg",
        },
        { label: "Clip", url: "/clip", image: "https://y.test/clip.jpg" },
      ],
    })
    expect(html).toContain(
      '<span class="thumb cover over-icon" style="background-image:url(&quot;https://y.test/og.jpg&quot;),url(&quot;https://y.test/i.ico&quot;)"></span>',
    )
    expect(html).toContain(
      '<span class="thumb cover" style="background-image:url(&quot;https://y.test/clip.jpg&quot;)"></span>',
    )
  })

  test("a grid or carousel with pictures draws image tiles; a list pictures only Links with a preview image", () => {
    const yt = { label: "YouTube", url: "/yt", image: "https://y.test/og.jpg" }
    const plain = { label: "Plain", url: "/plain" }
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        { heading: "Grid", collapsible: false, layout: "grid" },
        yt,
        plain,
        { heading: "List", collapsible: false, layout: "list" },
        yt,
        { heading: "Bare", collapsible: false, layout: "carousel" },
        plain,
      ],
    })
    // Every tile in a pictured grid gets the media shape, the plain one an initial.
    expect(html).toMatch(/>Grid<\/h2><ul class="grid"><li[^>]*><a class="item media" href="\/yt">/)
    expect(html).toContain(
      '<a class="item media" href="/plain"><span class="thumbs" aria-hidden="true"><span class="thumb">P</span>',
    )
    // In a list, a Link with a preview image is a card with it above its label.
    expect(html).toMatch(/>List<\/h2><ul><li[^>]*><a class="item media" href="\/yt">/)
    expect(html).toMatch(
      />Bare<\/h2><ul class="carousel"><li[^>]*><a class="item" href="\/plain">Plain<\/a>/,
    )
  })

  test("a favicon URL can't break out of its CSS string or attribute", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [group("F"), link("x", 'https://x.test/a");}body{display:none}/*"><script>')],
    })
    expect(html).not.toContain("<script")
    // The whole URL stays one quoted CSS string: its quote is escaped as \22.
    expect(html).toContain(
      'background-image:url(&quot;https://x.test/a\\22 );}body{display:none}/*\\22 &gt;&lt;script&gt;&quot;)"',
    )
  })

  test("placeItems puts a Link in the Group above it, or at the top level", () => {
    expect(
      LinkTreeUtil.placeItems([
        // No Group yet: the top level, whatever it asks.
        { depth: 1 },
        { heading: true },
        // No depth: in the Group above it, as Links always were.
        {},
        { depth: 1 },
        // The top level, after a Group, which closes it.
        { depth: 0 },
        // So a Link after that can't go back into the Group: lowered.
        { depth: 1 },
        { heading: true },
        { depth: 1 },
      ]),
    ).toEqual([
      { depth: 0, max: 0 },
      { depth: 0, max: 0 },
      { depth: 1, max: 1 },
      { depth: 1, max: 1 },
      { depth: 0, max: 1 },
      { depth: 0, max: 0 },
      { depth: 0, max: 0 },
      { depth: 1, max: 1 },
    ])
  })

  test("Links and Groups interleave in page order", () => {
    const link = (label: string, depth: number) => ({ label, url: `/${label}`, depth })
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        link("first", 0),
        { heading: "Work", collapsible: false, layout: "list" },
        link("inside", 1),
        link("between", 0),
        { heading: "Shop", collapsible: false, layout: "grid" },
        link("buy", 1),
        link("last", 0),
      ],
    })
    const at = (text: string) => html.indexOf(text)
    expect(at('href="/first"')).toBeLessThan(at(">Work</h2>"))
    expect(at(">Work</h2>")).toBeLessThan(at('href="/inside"'))
    expect(at('href="/inside"')).toBeLessThan(at('href="/between"'))
    expect(at('href="/between"')).toBeLessThan(at(">Shop</h2>"))
    expect(at(">Shop</h2>")).toBeLessThan(at('href="/buy"'))
    expect(at('href="/buy"')).toBeLessThan(at('href="/last"'))
    // A top-level Link after a Group is a button of its own, outside the Group.
    expect(html).toMatch(/<\/section><ul><li[^>]*><a class="item" href="\/between">/)
  })
})
