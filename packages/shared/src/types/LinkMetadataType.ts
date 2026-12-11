export type Metadata = {
  name: string | null
  description: string | null
  icon_url: string | null
  /** The destination's own preview image (`og:image` or `twitter:image`). */
  thumbnail_url: string | null
}

/** The link-metadata port: what `LinkService` asks for a destination's title, description and icon. */
export interface MetadataFetcher {
  fetch(destination: string): Promise<Metadata>
}
