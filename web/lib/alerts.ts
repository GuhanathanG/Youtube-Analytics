import "server-only";
import { engineFreshness } from "./freshness";
import { sql, ensureRls } from "./db";
import { clip } from "@/lib/clip";
import { lastFullWeeks } from "./health-math";

/**
 * 2. Alerts. Checked on every engine run; each alert is sent once (unique key).
 *  - new upload from a watched creator
 *  - negative spike: a recent video's last-6-hours comments are much more negative than the channel's usual
 *  - viral comment: a recent comment with far more likes than the channel's typical comment
 * Shown on the website, and sent to Telegram when TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID are set (free).
 */
export type Alert = { id: number; kind: string; title: string; body: string; link: string | null; created_at: string };

let ready = false;
async function ensureTable() {
  if (ready) return;
  const db = sql();
  await db`create table if not exists alerts (
    id serial primary key, kind text not null, key text not null unique, title text not null,
    body text not null default '', link text, created_at timestamp not null default (now() at time zone 'utc'),
    sent boolean not null default false)`;
  await ensureRls("alerts");
  ready = true;
}

export const telegramConfigured = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);

async function sendTelegram(text: string): Promise<boolean> {
  if (!telegramConfigured()) return false;
  try {
    const base = process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org"; // overridable only for tests
    const res = await fetch(`${base}/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function raise(kind: string, key: string, title: string, body: string, link: string | null): Promise<boolean> {
  const db = sql();
  const rows = await db`insert into alerts (kind, key, title, body, link) values (${kind}, ${key}, ${title}, ${body}, ${link})
    on conflict (key) do nothing returning id`;
  if (!rows.length) return false; // already alerted
  const site = process.env.SITE_URL ?? "";
  const sent = await sendTelegram(`${title}\n${body}${link && site ? `\n${site}${link}` : ""}`);
  const pushed = await import("./push").then((p) => p.sendPush(title, body, link ?? "/", key)).catch(() => 0);
  if (sent || pushed) await db`update alerts set sent = true where id = ${rows[0].id as number}`;
  return true;
}

/** Look for alert-worthy events. Cheap: a few aggregate queries. Returns how many new alerts were raised. */
export async function checkAlerts(): Promise<number> {
  await ensureTable();
  const db = sql();
  let raised = 0;

  // New uploads (published in the last 2 days, first seen in the last 6 hours).
  const uploads = await db`
    select v.id, v.title, ch.title as channel from videos v join channels ch on ch.id = v.channel_id
    where ch.active and v.published_at >= (now() at time zone 'utc') - interval '2 days'
      and v.stats_updated_at >= (now() at time zone 'utc') - interval '6 hours'`;
  for (const v of uploads) {
    if (await raise("upload", `upload:${v.id}`, `🎬 New video from ${v.channel}`, String(v.title), `/videos/${v.id}`)) raised++;
  }

  // Negative spike on videos from the last 7 days.
  const spikes = await db`
    with base as (
      select channel_id, avg(case when sentiment = 'negative' then 1.0 else 0 end) as neg
      from comments where sentiment is not null and published_at >= (now() at time zone 'utc') - interval '60 days'
      group by channel_id),
    recent as (
      select c.video_id, c.channel_id, count(*) as n, avg(case when c.sentiment = 'negative' then 1.0 else 0 end) as neg
      from comments c join videos v on v.id = c.video_id
      where c.sentiment is not null and c.published_at >= (now() at time zone 'utc') - interval '6 hours'
        and v.published_at >= (now() at time zone 'utc') - interval '7 days'
      group by c.video_id, c.channel_id)
    select r.video_id, r.n::int, r.neg::float8, b.neg::float8 as base, v.title, ch.title as channel
    from recent r join base b using (channel_id) join videos v on v.id = r.video_id join channels ch on ch.id = r.channel_id
    where r.n >= 15 and r.neg >= 0.4 and r.neg >= b.neg + 0.2`;
  const day = new Date().toISOString().slice(0, 10);
  for (const s of spikes) {
    if (await raise("negative", `negative:${s.video_id}:${day}`, `⚠️ Negative spike on ${s.channel}`,
      `${Math.round((s.neg as number) * 100)}% of the last ${s.n} comments are negative (usually ${Math.round((s.base as number) * 100)}%) on “${s.title}”`,
      `/videos/${s.video_id}?tab=negative`)) raised++;
  }

  // Viral comments from the last 48 hours.
  const viral = await db`
    with typical as (
      select channel_id, percentile_cont(0.9) within group (order by like_count) as p90
      from comments where published_at >= (now() at time zone 'utc') - interval '60 days' group by channel_id)
    select c.id, c.video_id, c.text, c.like_count, c.author_name, ch.title as channel
    from comments c join typical t using (channel_id) join channels ch on ch.id = c.channel_id
    where c.published_at >= (now() at time zone 'utc') - interval '48 hours'
      and c.like_count >= greatest(100, t.p90 * 20)
    order by c.like_count desc limit 5`;
  for (const c of viral) {
    if (await raise("viral", `viral:${c.id}`, `🔥 Viral comment on ${c.channel} (${c.like_count} likes)`,
      `${c.author_name ?? "Viewer"}: ${clip(String(c.text), 200)}`, `/videos/${c.video_id}`)) raised++;
  }
  return raised;
}

export async function recentAlerts(limit = 20, channelId: string | null = null): Promise<Alert[]> {
  await ensureTable();
  // Alerts link to a channel or one of its videos; with a channel chosen, show only that channel's.
  return (await sql()`select a.id, a.kind, a.title, a.body, a.link, a.created_at from alerts a
    where ${channelId}::text is null or a.link = ${"/channels/" + (channelId ?? "")} or a.link = ${"/report/" + (channelId ?? "")}
      or exists (select 1 from videos v where v.channel_id = ${channelId} and a.link = '/videos/' || v.id)
    order by a.created_at desc limit ${limit}`) as unknown as Alert[];
}

export async function sendTestAlert(): Promise<{ ok: boolean; message: string }> {
  if (!telegramConfigured()) return { ok: false, message: "Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Vercel first (see README)." };
  const ok = await sendTelegram("✅ Creator Pulse alerts are connected.");
  return ok ? { ok, message: "Test message sent. Check Telegram." } : { ok, message: "Telegram refused the message. Check the bot token and chat id." };
}

/**
 * 4. Weekly report: every Monday from 03:00 UTC (8:30 AM in India) one Telegram message per channel
 * with the week's numbers and a link to the full printable report. Sent once per week (unique key).
 */
export async function sendWeeklyReports(now = new Date()): Promise<number> {
  if (process.env.WEEKLY_REPORT_ANY_DAY !== "1" && (now.getUTCDay() !== 1 || now.getUTCHours() < 3)) return 0; // (any day: tests only)
  await ensureTable();
  const { channelHealth, unansweredQuestions } = await import("./creator-insights");
  const { channelAnalytics, channelTopics } = await import("./analytics");
  const week = now.toISOString().slice(0, 10);
  const chans = await sql()`select id, title from channels where active and coalesce(role, '') <> 'training'`;
  let sent = 0;
  for (const c of chans) {
    const [done] = await sql()`select 1 from alerts where key = ${`weekly:${c.id}:${week}`}`;
    if (done) continue;
    const [h, a, topics, qs] = await Promise.all([channelHealth(c.id as string), channelAnalytics(c.id as string),
      channelTopics(c.id as string), unansweredQuestions(c.id as string, 1).catch(() => [])]);
    const [prev, last] = lastFullWeeks(h.weekly, now);
    const pct = (x?: number, y?: number) => (x !== undefined && y ? `${x >= y ? "+" : ""}${Math.round(((x - y) / y) * 100)}%` : "");
    const best = a.videos.filter((v) => v.outlier !== null && v.ageDays <= 10).sort((x, y) => y.outlier! - x.outlier!)[0];
    const rising = topics.filter((t) => (t.trend_pct ?? 0) >= 10)[0];
    const lines = [
      `Health ${h.score ?? "–"}/100 (${h.grade})`,
      `Comments last week: ${(last?.comments ?? 0).toLocaleString("en")} ${pct(last?.comments, prev?.comments)}`.trim(),
      last?.mood != null ? `Mood: ${Math.round(last.mood * 100)}${prev?.mood != null ? ` (${last.mood >= prev.mood ? "▲" : "▼"}${Math.abs(Math.round((last.mood - prev.mood) * 100))})` : ""}` : "",
      `Uploads: ${last?.uploads ?? 0}`,
      best ? `Best recent video: “${clip(best.title, 70)}” (${best.outlier!.toFixed(1)}× usual)` : "",
      rising ? `Rising topic: ${rising.label} ▲${Math.round(rising.trend_pct!)}%` : "",
      qs[0] ? `Top unanswered question: “${clip(qs[0].text, 100)}”` : "",
    ].filter(Boolean);
    if (await raise("weekly", `weekly:${c.id}:${week}`, `📊 Weekly report · ${c.title}`, lines.join("\n"), `/report/${c.id}`)) sent++;
  }
  return sent;
}

/* ------------------------------------------------------------------ engine health alarm */
/**
 * Health checks (on the engine's ~10-minute turn). Each problem alerts once per window (6 hours by
 * default), on Telegram and phone push, so a stuck part is noticed within minutes instead of hours.
 * The opposite case — this engine itself stopping — is checked by the GitHub background job.
 */
export async function checkHealth(): Promise<number> {
  await ensureTable();
  const db = sql();
  const hours = Number(process.env.HEALTH_ALERT_EVERY_HOURS ?? 6);
  const window = `${new Date().toISOString().slice(0, 10)}-${Math.floor(new Date().getUTCHours() / hours)}`;
  let raised = 0;
  const alert = async (what: string, title: string, body: string, link = "/manage") => {
    if (await raise("health", `health:${what}:${window}`, title, body, link)) raised++;
  };

  // 1. The background job (GitHub) hasn't started for 2+ hours.
  const [job] = await db`select max(started_at) as at from run_log`.catch(() => [{ at: null }]);
  const jobAge = job?.at ? (Date.now() - new Date(String(job.at).replace(" ", "T") + "Z").getTime()) / 3600_000 : null;
  if (jobAge !== null && jobAge > Number(process.env.HEALTH_JOB_HOURS ?? 2)) {
    await alert("job", "🛠 Background job stopped",
      `It last ran ${Math.round(jobAge)} hours ago. History download and bulk AI reading are paused. Check GitHub → Actions → "Sync & analyze".`);
  }

  // 2. The AI read nothing in the last hour although comments are waiting (keys used up or wrong).
  // Waiting = actually unread in the main database (archived older comments are read by their own job).
  const [ai] = await db`select (select coalesce(sum(ai_hour), 0) from channel_summary)::int as hour,
      (select count(*) from comments where ai_at is null)::int as waiting`.catch(() => [{ hour: 1, waiting: 0 }]);
  if (Number(ai?.hour) === 0 && Number(ai?.waiting) > Number(process.env.HEALTH_AI_BACKLOG ?? 200)) {
    await alert("ai", "🤖 AI stopped reading comments",
      `${Number(ai.waiting).toLocaleString("en")} comments are waiting and none were read in the last hour. Free AI limits may be used up, or a key expired — run GitHub → Actions → "Check AI keys".`);
  }

  // 3. The database is nearly full (free plan: 500 MB).
  const [size] = await db`select pg_database_size(current_database())::float8 / 1048576 as mb`;
  const limit = Number(process.env.STORAGE_LIMIT_MB ?? 500);
  if (Number(size.mb) > limit * 0.85) {
    await alert("storage", "💾 Database nearly full",
      `${Math.round(Number(size.mb))} MB of ${limit} MB used. Old comments move to the archive automatically above 70%; if this keeps rising, check the archive step.`);
  }

  // 4. YouTube's daily quota used up well before the daily reset (midnight Pacific).
  const [q] = await db`select units from quota_usage where day = to_char((now() at time zone 'America/Los_Angeles'), 'YYYY-MM-DD')`;
  const ptHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hour12: false }).format(new Date()));
  if (Number(q?.units ?? 0) >= Number(process.env.DAILY_QUOTA ?? 9500) * 0.98 && ptHour < 18) {
    await alert("quota", "📉 YouTube quota used up early",
      `Today's YouTube quota ran out before 6 pm Pacific. New comments still arrive by RSS/push, but history and stats wait for the reset (midnight Pacific, about 1:30 pm India time).`);
  }

  // 6. Any engine well past its "should have run within" limit (docs/ENGINES_PHASE.md E1).
  //    The job and the live engine have their own alarms above / in the GitHub job.
  const checks = await engineFreshness().catch(() => []);
  for (const c of checks.filter((x) => x.state === "bad" && x.key !== "job" && x.key !== "live")) {
    await alert(`fresh-${c.key}`, `⏱ ${c.label} is behind`, `${c.what}: ${c.note}.`);
  }

  // 5. The engine itself keeps failing (same error on the last run).
  const [st] = await db`select last_result from live_state where id = 1`.catch(() => [null]);
  try {
    const last = st?.last_result ? JSON.parse(st.last_result as string) : null;
    if (last?.status === "error") await alert("engine", "⚠️ Engine error", String(last.message ?? "unknown error").slice(0, 300));
  } catch { /* ignore */ }
  return raised;
}
