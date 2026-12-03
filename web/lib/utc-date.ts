/**
 * Dates for charts that render on the server and again in the browser. The built-in formatter's month names depend
 * on the ICU version ("Sep" in one, "Sept" in another), and a date without a time zone is read as local time, so the
 * server (UTC) and an Indian browser drew different labels, and React threw a hydration error (#418).
 * These give the same text everywhere.
 */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-11-03 12:00:00" (database text, UTC) or an ISO string → milliseconds, always as UTC. */
export function parseUtc(s: string): number {
  const t = s.trim().replace(" ", "T");
  if (!t.includes("T")) return Date.parse(`${t}T00:00:00Z`);
  return Date.parse(/([zZ]|[+-]\d\d:?\d\d)$/.test(t) ? t : `${t}Z`);
}

/** day "3", month "Dec" / "December", year "2026" / "26" — any of them, in that order, UTC. */
export function utcDate(ms: number, o: { day?: boolean; month?: "short" | "long"; year?: "numeric" | "2-digit"; pad?: boolean }): string {
  const d = new Date(ms);
  const parts: string[] = [];
  if (o.day) parts.push(o.pad ? String(d.getUTCDate()).padStart(2, "0") : String(d.getUTCDate()));
  if (o.month) parts.push((o.month === "long" ? MONTH : MON)[d.getUTCMonth()]);
  if (o.year) parts.push(o.year === "2-digit" ? String(d.getUTCFullYear()).slice(-2) : String(d.getUTCFullYear()));
  return parts.join(" ");
}
