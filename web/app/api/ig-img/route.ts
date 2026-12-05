import { type NextRequest } from "next/server";

/**
 * An Instagram post's image, fetched by our server. Stored Instagram image links expire after a few days, and the
 * fresh copy Instagram hands out (instagram.com/p/<code>/media) is marked same-site only, so browsers won't show it
 * on our pages. Fetched here, it works; Vercel's cache keeps each image, so Instagram is asked about once a week per
 * post. Signed-in visitors only (proxy.ts), Instagram post images only: it is not an open proxy. No database use.
 */
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const IMAGE_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/;
const MAX_BYTES = 3_000_000;

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("c") ?? "";
  const size = request.nextUrl.searchParams.get("s") ?? "m";
  if (!/^[A-Za-z0-9_-]{5,40}$/.test(code) || !["t", "m", "l"].includes(size)) return new Response("Bad request", { status: 400 });
  // Instagram sometimes answers a burst of requests with "too many" (a redirect to its login page): one more try
  // after a short pause usually gets the image.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500));
    try {
      const res = await fetch(`https://www.instagram.com/p/${code}/media/?size=${size}`, {
        headers: { "User-Agent": UA, Accept: "image/avif,image/webp,image/*,*/*;q=0.8" }, redirect: "follow",
        signal: AbortSignal.timeout(10_000), cache: "no-store",
      });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !type.startsWith("image/") || !IMAGE_HOST.test(new URL(res.url).hostname)) throw new Error(`${res.status} ${type}`);
      const body = await res.arrayBuffer();
      if (body.byteLength > MAX_BYTES) throw new Error("too big");
      return new Response(body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=604800" } });
    } catch { /* try again, then give up */ }
  }
  // Deleted or private post, or Instagram still saying no: an empty frame, asked again in 10 minutes
  // (usually a passing rate limit, so not cached for long).
  return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=600, s-maxage=600" } });
}
