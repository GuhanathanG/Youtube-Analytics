import { type NextRequest } from "next/server";
import { IMAGE_HOST, keepThumb, keptThumb } from "@/lib/ig-thumbs";

/**
 * An Instagram post's image, fetched by our server. Stored Instagram image links expire after a few days, and the
 * fresh copy Instagram hands out (instagram.com/p/<code>/media) is marked same-site only, so browsers won't show it
 * on our pages. Fetched here, it works; Vercel's cache keeps each image, so Instagram is asked about once a week per
 * post. Signed-in visitors only (proxy.ts), Instagram post images only: it is not an open proxy.
 *
 * Instagram sometimes refuses our server for a while (rate limit → login page). So every image that does arrive is
 * also kept in the database (ig_thumbs, lib/ig-thumbs.ts) and served from there afterwards.
 */
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const MAX_BYTES = 3_000_000;
const CACHED = "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=604800";

/** The answer of `work`, or null once `ms` have passed. A picture must never hold a page's loading up: on 8 Dec one
 *  post page waited ~70 s for its picture. Every step below has its own deadline, ~12 s in all at worst. */
function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  return Promise.race([work.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

async function fromInstagram(code: string, size: string): Promise<{ type: string; body: ArrayBuffer } | null> {
  // One more try after a short pause: a passing rate limit often clears.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500));
    try {
      const res = await fetch(`https://www.instagram.com/p/${code}/media/?size=${size}`, {
        headers: { "User-Agent": UA, Accept: "image/avif,image/webp,image/*,*/*;q=0.8" }, redirect: "follow",
        signal: AbortSignal.timeout(4_000), cache: "no-store",
      });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !type.startsWith("image/") || !IMAGE_HOST.test(new URL(res.url).hostname)) throw new Error(`${res.status} ${type}`);
      const body = await res.arrayBuffer();
      if (body.byteLength > MAX_BYTES) throw new Error("too big");
      return { type, body };
    } catch { /* try again, then give up */ }
  }
  return null;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("c") ?? "";
  const size = request.nextUrl.searchParams.get("s") ?? "m";
  if (!/^[A-Za-z0-9_-]{5,40}$/.test(code) || !["t", "m", "l"].includes(size)) return new Response("Bad request", { status: 400 });

  // Our own copy first: a post's picture doesn't change, and every request Instagram doesn't see is one it can't refuse.
  try {
    const kept = await within(3000, keptThumb(code, size));
    if (kept) return new Response(kept.body, { headers: { "Content-Type": kept.type, "Cache-Control": CACHED } });
  } catch { /* no copy table yet, or the database is busy: ask Instagram */ }
  const fresh = await within(6000, fromInstagram(code, size));
  if (fresh) {
    await within(2000, keepThumb(code, size, fresh.type, fresh.body)); // keeping a copy is a bonus
    return new Response(fresh.body, { headers: { "Content-Type": fresh.type, "Cache-Control": CACHED } });
  }
  // Instagram said no and there's no copy of this size: another size of the same picture beats an empty frame.
  try {
    const other = await within(3000, keptThumb(code, size, true));
    if (other) return new Response(other.body, { headers: { "Content-Type": other.type, "Cache-Control": "public, max-age=3600, s-maxage=3600" } });
  } catch { /* fall through */ }
  // Deleted or private post, or nothing kept yet: an empty frame, asked again in 10 minutes.
  return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=600, s-maxage=600" } });
}
