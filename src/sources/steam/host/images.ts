/** The images of the Steam card: which addresses may be loaded, and where a game's cover is. */

/**
 * Only https images from Steam's static CDN hosts may be fetched, so a
 * manipulated API response cannot make the app contact arbitrary hosts.
 * @param url the image URL
 * @returns whether the URL may be fetched
 */
export function isAllowedImageUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && (hostname === "steamstatic.com" || hostname.endsWith(".steamstatic.com"));
  } catch {
    return false;
  }
}

/**
 * Cover image URL of a game on Steam's CDN.
 * @param appId the Steam app ID
 * @returns the header image URL
 */
export function coverUrl(appId: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;
}
