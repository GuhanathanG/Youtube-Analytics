/** AI answers are JSON written by a model: a list item meant to be text sometimes comes back as an object
 * ({"suggestion": "…"}) or a number. React can't show an object (the page crashes), so turn anything into text. */
export function aiText(x: unknown): string {
  if (x == null) return "";
  if (typeof x === "string") return x;
  if (typeof x === "number" || typeof x === "boolean") return String(x);
  if (Array.isArray(x)) return x.map(aiText).filter(Boolean).join(", ");
  if (typeof x === "object") return Object.values(x as Record<string, unknown>).map(aiText).filter(Boolean).join(" — ");
  return "";
}

/** A list from AI JSON as plain text items (anything that isn't a list becomes an empty list). */
export const aiList = (items: unknown): string[] => (Array.isArray(items) ? items.map(aiText).filter(Boolean) : []);
