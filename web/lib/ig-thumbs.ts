import "server-only";
import { ensureRls, sql } from "./db";

/**
 * Our own copy of each Instagram post's thumbnail (ig_thumbs). Instagram's image links expire after a few days and
 * its servers sometimes refuse ours, so a copy is kept: taken when the post is collected (its link is fresh then)
 * and whenever /api/ig-img fetches one. Small images only; a few MB in all.
 */
export const IMAGE_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/;
export const MAX_KEEP = 300_000;

let ready = false;
export async function thumbStore() {
  const db = sql();
  if (!ready) {
    await db`create table if not exists ig_thumbs (code text not null, size text not null, type text not null, body bytea not null,
      fetched_at timestamp not null default (now() at time zone 'utc'), primary key (code, size))`;
    await ensureRls("ig_thumbs");
    ready = true;
  }
  return db;
}

export async function keepThumb(code: string, size: string, type: string, body: ArrayBuffer): Promise<void> {
  if (body.byteLength > MAX_KEEP || !type.startsWith("image/")) return;
  const db = await thumbStore();
  await db`insert into ig_thumbs (code, size, type, body) values (${code}, ${size}, ${type}, ${Buffer.from(body)})
    on conflict (code, size) do update set type = excluded.type, body = excluded.body, fetched_at = excluded.fetched_at`;
}

/** The kept copy of this size; with `anySize`, another size will do (when Instagram can't be reached). Copies taken
 *  at collection time are stored as "m" and also stand in for the small "t". */
export async function keptThumb(code: string, size: string, anySize = false): Promise<{ type: string; body: ArrayBuffer } | null> {
  const db = await thumbStore();
  const ok = anySize ? ["t", "m", "l"] : size === "t" ? ["t", "m"] : [size];
  const [kept] = await db`select type, body from ig_thumbs where code = ${code} and size in ${db(ok)}
    order by (size = ${size}) desc, (size = 'm') desc, fetched_at desc limit 1`;
  if (!kept) return null;
  const b = kept.body as Buffer;
  return { type: kept.type as string, body: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
}

/** Copy the thumbnails of these posts from the links a provider just gave us (fresh, so they work). Posts that
 *  already have a copy are skipped; a few at a time so a collection run stays quick. */
export async function keepPostThumbs(posts: { code: string; url: string | null }[], limit = 12): Promise<number> {
  const db = await thumbStore();
  const codes = posts.filter((p) => p.url).map((p) => p.code);
  if (!codes.length) return 0;
  const have = new Set((await db`select code from ig_thumbs where code in ${db(codes)}`).map((r) => r.code as string));
  let kept = 0;
  for (const p of posts.filter((x) => x.url && !have.has(x.code)).slice(0, limit)) {
    try {
      const u = new URL(p.url!);
      if (u.protocol !== "https:" || !IMAGE_HOST.test(u.hostname)) continue;
      const res = await fetch(u, { signal: AbortSignal.timeout(8000), cache: "no-store" });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok) continue;
      await keepThumb(p.code, "m", type, await res.arrayBuffer());
      kept++;
    } catch { /* one picture missing is fine */ }
  }
  return kept;
}
