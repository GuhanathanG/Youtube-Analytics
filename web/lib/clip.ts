/**
 * The first n characters of a string without cutting an emoji in half. `s.slice(0, n)` counts UTF-16 units, so it
 * can keep half of an emoji (a lone surrogate): the server sends that as "�" while the browser keeps it as is, and
 * React throws a hydration error (#418). That broke the Analytics page for a title ending "…Ready ஆகிட்டோம் 🎃".
 */
export function clip(s: string | null | undefined, n: number): string {
  if (!s) return "";
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut; // drop a leading half of a pair
}

/** First character (a whole emoji or letter), for avatar placeholders. */
export const initial = (s: string | null | undefined): string => (s ? Array.from(s)[0] ?? "" : "");
