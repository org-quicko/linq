import { expect, test } from "bun:test"
import { pixelEmbedCode } from "../lib/pixels"

test("pixel markup escapes the image attribute without adding credentials or scripts", () => {
  expect(pixelEmbedCode('https://links.test/mail?x=1&label="<news>"')).toBe(
    '<img src="https://links.test/mail?x=1&amp;label=&quot;&lt;news&gt;&quot;" width="1" height="1" alt="">',
  )
})
