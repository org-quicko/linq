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

  test("a top-level icons Section is a row of icons in the header, wherever it sits", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        blog,
        { heading: "Shop", collapsible: false, layout: "list" },
        blog,
        { heading: "Socials", collapsible: true, layout: "icons" },
        { label: "X", url: "https://x.com/me", icon: "https://x.com/favicon.ico" },
        { label: "GitHub", url: "https://github.com/me" },
      ],
    })
    const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"))
    // Named by the Heading, not shown, and never folded.
    expect(header).toContain('<nav class="icons" id="socials" aria-label="Socials">')
    expect(header).not.toContain("<summary")
    // Each icon is the favicon, else the initial, named by the label.
    expect(header).toContain(
      '<a href="https://x.com/me" aria-label="X" title="X"><span class="glyph" style="background-image:url(&quot;https://x.com/favicon.ico&quot;)">',
    )
    expect(header).toContain('aria-label="GitHub" title="GitHub">G</a>')
    // Nothing of it is left below the header.
    expect(html.slice(html.indexOf("</header>"))).not.toContain("icons")
  })
})

describe("Folders", () => {
  const folder = (heading: string, depth = 0) => ({
    heading,
    collapsible: false,
    layout: "folder" as const,
    depth,
  })
  const link = (label: string, icon: string | null = null) => ({ label, url: `/${label}`, icon })

  test("a Folder is a card on the page that opens its own view, with no script", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        folder("Design"),
        link("app", "https://x.test/favicon.ico"),
        link("system"),
        folder("Specs", 1),
        link("spec"),
      ],
    })
    expect(html).not.toContain("<script")
    // The card links to the Folder's view and previews its first three entries:
    // a favicon, an initial for a Link without one, and the nested Folder.
    expect(html).toMatch(
      /<ul class="folders"><li[^>]*><a class="folder" href="#design" target="_self">/,
    )
    const card = html.slice(html.indexOf('class="folder" href="#design"'))
    expect(card).toMatch(
      /^[\s\S]*?<span class="thumbs" aria-hidden="true"><span class="thumb icon" style="background-image:url\(&quot;https:\/\/x\.test\/favicon\.ico&quot;\)"><\/span><span class="thumb">S<\/span><span class="thumb"><svg/,
    )
    // It counts every Link inside, nested Folders included.
    expect(card).toMatch(/<strong>Design<\/strong><small>3 links<\/small>/)
    // Each Folder has a view, a sibling of the home content that :target reveals.
    expect(html).toContain('<section class="folder-view" id="design">')
    expect(html).toContain('<section class="folder-view" id="specs">')
    expect(html).toContain(".folder-view:target")
  })

  test("a preview image covers the tile, with the favicon beneath for when it fails", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        folder("Videos"),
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

  test("a grid or carousel with pictures draws image tiles; a list stays text", () => {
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
    expect(html).toMatch(/>List<\/h2><ul><li[^>]*><a class="item" href="\/yt">YouTube<\/a>/)
    expect(html).toMatch(
      />Bare<\/h2><ul class="carousel"><li[^>]*><a class="item" href="\/plain">Plain<\/a>/,
    )
  })

  test("a favicon URL can't break out of its CSS string or attribute", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [folder("F"), link("x", 'https://x.test/a");}body{display:none}/*"><script>')],
    })
    expect(html).not.toContain("<script")
    // The whole URL stays one quoted CSS string: its quote is escaped as \22.
    expect(html).toContain(
      'background-image:url(&quot;https://x.test/a\\22 );}body{display:none}/*\\22 &gt;&lt;script&gt;&quot;)"',
    )
  })

  test("a nested Folder's view leads back up through breadcrumbs", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [folder("Design"), folder("Specs", 1), folder("Drafts", 2), link("draft")],
    })
    const view = html.slice(html.indexOf('id="drafts"'))
    expect(view).toMatch(
      /^[\s\S]*?<nav class="crumbs" aria-label="Breadcrumb"><a href="#" target="_self">Ada<\/a><span aria-hidden="true">\/<\/span><a href="#design" target="_self">Design<\/a><span aria-hidden="true">\/<\/span><a href="#specs" target="_self">Specs<\/a><span aria-hidden="true">\/<\/span><span aria-current="page">Drafts<\/span><\/nav>/,
    )
    // A Folder's own Links are cards in its view, not on the home page.
    expect(view).toMatch(/<ul class="cards"><li[^>]*><a class="card" href="\/draft">/)
    expect(html.slice(0, html.indexOf('class="folder-view"'))).not.toContain('href="/draft"')
  })

  test("a list Section inside a Folder draws in the Folder's view", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        folder("Work"),
        { heading: "Talks", collapsible: false, layout: "grid", depth: 1 },
        link("talk"),
      ],
    })
    const view = html.slice(html.indexOf('id="work"'))
    expect(view).toMatch(/<h2 id="talks"[^>]*>Talks<\/h2><ul class="grid">/)
  })

  test("a Folder with no Links left anywhere inside is dropped, card and view", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [folder("Empty"), folder("Also empty", 1), folder("Full"), link("x")],
    })
    expect(html).not.toContain("Empty")
    expect(html).not.toContain('id="empty"')
    expect(html).toContain('<section class="folder-view" id="full">')
  })

  test("placeItems nests a Heading only inside the Folder just above it", () => {
    const list = { layout: "list" as const }
    const dir = { layout: "folder" as const }
    expect(
      LinkTreeUtil.placeItems([
        { ...dir, depth: 0 },
        { ...dir, depth: 1 },
        { ...dir, depth: 2 },
        // Past the deepest level: lowered to it.
        { ...dir, depth: 3 },
        // A list Section holds no Headings, so the one after it can't go below it.
        { ...list, depth: 1 },
        { ...list, depth: 2 },
        { ...dir, depth: 0 },
      ]),
    ).toEqual([
      { depth: 0, max: 0 },
      { depth: 1, max: 1 },
      { depth: 2, max: 2 },
      { depth: 2, max: 2 },
      { depth: 1, max: 2 },
      { depth: 1, max: 1 },
      { depth: 0, max: 1 },
    ])
  })

  test("placeItems puts a Link in any Section still open, or at the top, closing deeper ones", () => {
    const dir = { layout: "folder" as const }
    const list = { layout: "list" as const }
    expect(
      LinkTreeUtil.placeItems([
        { ...dir, depth: 0 },
        { ...list, depth: 1 },
        // No depth: inside the Section above it, as Links always were.
        {},
        // Back out to the Folder, closing the list Section.
        { depth: 1 },
        // So a Link can't go back into the list Section: lowered.
        { depth: 2 },
        // The top level, after a Folder.
        { depth: 0 },
        { ...dir, depth: 0 },
      ]),
    ).toEqual([
      { depth: 0, max: 0 },
      { depth: 1, max: 1 },
      { depth: 2, max: 2 },
      { depth: 1, max: 2 },
      { depth: 1, max: 1 },
      { depth: 0, max: 1 },
      { depth: 0, max: 0 },
    ])
  })

  test("Links and Sections interleave in page order, at the top and in a Folder", () => {
    const link = (label: string, depth: number) => ({ label, url: `/${label}`, depth })
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        link("first", 0),
        { heading: "Work", collapsible: false, layout: "folder", depth: 0 },
        link("inside", 1),
        { heading: "Old", collapsible: false, layout: "folder", depth: 1 },
        link("deep", 2),
        link("after-old", 1),
        link("between", 0),
        { heading: "Shop", collapsible: false, layout: "list", depth: 0 },
        link("buy", 1),
        link("last", 0),
      ],
    })
    const home = html.slice(
      html.indexOf('<div class="home">'),
      html.indexOf('<section class="folder-view"'),
    )
    const at = (text: string) => home.indexOf(text)
    // The top level, in order: a Link, the Folder's card, a Link, a Section, a Link.
    expect(at('href="/first"')).toBeLessThan(at('href="#work"'))
    expect(at('href="#work"')).toBeLessThan(at('href="/between"'))
    expect(at('href="/between"')).toBeLessThan(at(">Shop</h2>"))
    expect(at(">Shop</h2>")).toBeLessThan(at('href="/last"'))
    expect(home).not.toContain('href="/inside"')
    // In the Folder's view: its Link, the nested Folder, then the Link after it.
    const work = html.slice(html.indexOf('id="work"'), html.indexOf('id="old"'))
    expect(work.indexOf('href="/inside"')).toBeLessThan(work.indexOf('href="#old"'))
    expect(work.indexOf('href="#old"')).toBeLessThan(work.indexOf('href="/after-old"'))
    expect(work).not.toContain('href="/deep"')
  })

  test("a page cached before Folders renders every Heading at the top level", () => {
    const html = LinkTreeUtil.renderPage({
      ...PAGE,
      items: [
        { heading: "Old", collapsible: false, layout: "list" },
        { label: "Blog", url: "/blog" },
      ],
    })
    expect(html).toMatch(/>Old<\/h2><ul><li/)
    expect(html).not.toContain('class="folder-view"')
  })
})
