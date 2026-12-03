/**
 * Instagram's image links are signed and stop working a few days after we store them (the "oe=" part is the expiry
 * time, in hex seconds). Only the newest posts get fresh links on each scan, so older posts showed broken images.
 * For an expired link, use Instagram's public post-image address instead: it always redirects to a fresh copy, costs
 * nothing, and needs no key. YouTube links never expire and are returned unchanged.
 */
export function thumbUrl(id: string | null | undefined, url: string | null | undefined,
  size: "t" | "m" | "l" = "m", now: number = Date.now()): string | null {
  if (!id?.startsWith("ig_") || (url && !expired(url, now))) return url ?? null;
  const code = id.slice(3);
  return /^[A-Za-z0-9_-]{5,40}$/.test(code) ? `https://www.instagram.com/p/${code}/media/?size=${size}` : url ?? null;
}

/** True when a signed Instagram link has expired (or expires within the hour). Links without "oe=" never expire. */
export function expired(url: string, now: number = Date.now()): boolean {
  const m = url.match(/[?&]oe=([0-9A-Fa-f]{6,10})(?:&|$)/);
  return !!m && parseInt(m[1], 16) * 1000 < now + 3_600_000;
}
