/** An image URL is escaped as an HTML attribute, never fetched for a preview. */
export function pixelEmbedCode(url: string): string {
  const escaped = url
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
  return `<img src="${escaped}" width="1" height="1" alt="">`
}
